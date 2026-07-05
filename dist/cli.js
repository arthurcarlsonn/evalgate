#!/usr/bin/env node

// src/config.ts
import { readFileSync } from "fs";
import { dirname, resolve } from "path";
import fg from "fast-glob";
import { parse } from "yaml";
import { z } from "zod";

// src/types.ts
var ProviderError = class extends Error {
  constructor(message, retryable, status) {
    super(message);
    this.retryable = retryable;
    this.status = status;
  }
  retryable;
  status;
};
var ConfigError = class extends Error {
};

// src/config.ts
var providerSchema = z.enum(["anthropic", "openai", "openrouter", "mock"]);
var assertionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("contains"), value: z.string() }),
  z.object({ type: z.literal("not_contains"), value: z.string() }),
  z.object({ type: z.literal("icontains"), value: z.string() }),
  z.object({ type: z.literal("regex"), value: z.string() }),
  z.object({ type: z.literal("json_valid") }),
  z.object({ type: z.literal("json_schema"), schema_file: z.string() }),
  z.object({ type: z.literal("max_chars"), value: z.number().int().positive() }),
  z.object({
    type: z.literal("llm_judge"),
    rubric: z.string(),
    provider: providerSchema.optional(),
    model: z.string().optional()
  })
]);
var caseSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9._-]+$/, "case id must be alphanumeric with . _ -"),
  prompt: z.string().optional(),
  prompt_file: z.string().optional(),
  vars: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
  provider: providerSchema.optional(),
  model: z.string().optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  assert: z.array(assertionSchema).min(1)
});
var fileSchema = z.object({
  defaults: z.object({
    provider: providerSchema.default("anthropic"),
    model: z.string().default("claude-haiku-4-5"),
    temperature: z.number().min(0).max(2).default(0),
    max_tokens: z.number().int().positive().default(1024)
  }).default({}),
  cases: z.array(caseSchema).min(1)
});
var VAR_RE = /\{\{\s*([a-zA-Z0-9._-]+)\s*\}\}/g;
function substitute(template, vars, where) {
  const out = template.replace(VAR_RE, (_, name) => {
    if (!(name in vars)) {
      throw new ConfigError(`${where}: unknown variable {{${name}}} (not defined in vars)`);
    }
    return String(vars[name]);
  });
  return out;
}
function loadEvalFile(filePath) {
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    throw new ConfigError(`${filePath}: cannot read file`);
  }
  let data;
  try {
    data = parse(raw);
  } catch (err) {
    throw new ConfigError(`${filePath}: invalid YAML \u2014 ${err.message}`);
  }
  const parsed = fileSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ConfigError(`${filePath}: ${issue.path.join(".")} \u2014 ${issue.message}`);
  }
  const { defaults, cases } = parsed.data;
  const baseDir = dirname(filePath);
  const seen = /* @__PURE__ */ new Set();
  return cases.map((c) => {
    const where = `${filePath} (case "${c.id}")`;
    if (seen.has(c.id)) throw new ConfigError(`${where}: duplicate case id`);
    seen.add(c.id);
    if (c.prompt !== void 0 && c.prompt_file !== void 0) {
      throw new ConfigError(`${where}: prompt and prompt_file are mutually exclusive`);
    }
    let template;
    if (c.prompt !== void 0) {
      template = c.prompt;
    } else if (c.prompt_file !== void 0) {
      const promptPath = resolve(baseDir, c.prompt_file);
      try {
        template = readFileSync(promptPath, "utf8");
      } catch {
        throw new ConfigError(`${where}: prompt_file not found: ${c.prompt_file}`);
      }
    } else {
      throw new ConfigError(`${where}: one of prompt or prompt_file is required`);
    }
    const prompt = substitute(template, c.vars ?? {}, where);
    return {
      id: c.id,
      prompt,
      provider: c.provider ?? defaults.provider,
      model: c.model ?? defaults.model,
      temperature: c.temperature ?? defaults.temperature,
      maxTokens: c.max_tokens ?? defaults.max_tokens,
      assertions: c.assert,
      baseDir
    };
  });
}
async function loadConfig(pattern) {
  const files = await fg(pattern, { dot: false, absolute: true });
  files.sort();
  if (files.length === 0) {
    throw new ConfigError(`No eval files matched: ${pattern}`);
  }
  const cases = files.flatMap((f) => loadEvalFile(f));
  const ids = /* @__PURE__ */ new Set();
  for (const c of cases) {
    if (ids.has(c.id)) throw new ConfigError(`Duplicate case id across files: "${c.id}"`);
    ids.add(c.id);
  }
  return cases;
}

// src/report.ts
function gate(result, minPassRate) {
  return { minPassRate, passed: result.passRate >= minPassRate };
}
function failureNote(result) {
  if (result.error) return `error: ${result.error}`;
  const firstFailed = result.assertions.find((a) => !a.pass);
  return firstFailed ? firstFailed.message ?? firstFailed.type : "";
}
function renderMarkdown(result, gateInfo) {
  const lines = [];
  lines.push(`## evalgate: ${result.passed}/${result.total} passed (${result.passRate}%)`);
  lines.push("");
  lines.push("| Case | Provider/Model | Result | Failed assertion |");
  lines.push("|------|----------------|--------|------------------|");
  for (const c of result.cases) {
    const note = c.pass ? "" : failureNote(c).replace(/\|/g, "\\|");
    lines.push(`| ${c.id} | ${c.provider}/${c.model} | ${c.pass ? "PASS" : "FAIL"} | ${note} |`);
  }
  lines.push("");
  lines.push(
    `Gate: min_pass_rate ${gateInfo.minPassRate} -> ${gateInfo.passed ? "PASSED" : "FAILED"}`
  );
  return lines.join("\n");
}
function renderConsole(result, gateInfo) {
  return renderMarkdown(result, gateInfo);
}

// src/assertions/index.ts
import { readFileSync as readFileSync3 } from "fs";
import { resolve as resolve2 } from "path";
import { Ajv2020 } from "ajv/dist/2020.js";

// src/judge.ts
function buildJudgePrompt(rubric, output) {
  return [
    "You are a strict evaluator. Judge the RESPONSE against the RUBRIC.",
    "",
    `RUBRIC: ${rubric}`,
    "",
    "RESPONSE:",
    output,
    "",
    "Answer with exactly PASS or FAIL: <one line reason>. No other text."
  ].join("\n");
}
function parseVerdict(text) {
  const trimmed = text.trim();
  if (trimmed.toUpperCase().startsWith("PASS")) return { pass: true };
  if (/^FAIL:?/i.test(trimmed)) {
    const reason = trimmed.replace(/^FAIL:?\s*/i, "").split("\n")[0] ?? "";
    return { pass: false, message: reason || "judge returned FAIL" };
  }
  return { pass: false, message: `judge returned unrecognized verdict: ${trimmed.slice(0, 80)}` };
}
async function runJudge(rubric, output, judgeProvider, judgeProviderId, model, evalCase, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await judgeProvider({
      model,
      prompt: buildJudgePrompt(rubric, output),
      temperature: 0,
      maxTokens: 256,
      signal: controller.signal,
      isJudge: true,
      mockDir: evalCase.baseDir
    });
    const verdict = parseVerdict(result.text);
    return {
      type: "llm_judge",
      pass: verdict.pass,
      ...verdict.message ? { message: `llm_judge: ${verdict.message}` } : {}
    };
  } catch (err) {
    return {
      type: "llm_judge",
      pass: false,
      message: `llm_judge errored (${judgeProviderId}/${model}): ${err.message}`
    };
  } finally {
    clearTimeout(timer);
  }
}

// src/providers/anthropic.ts
var anthropic = async (req) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new ProviderError("ANTHROPIC_API_KEY is not set", false);
  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: req.signal ?? null,
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: req.model,
        max_tokens: req.maxTokens,
        temperature: req.temperature,
        messages: [{ role: "user", content: req.prompt }]
      })
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    throw new ProviderError("anthropic: network error", true);
  }
  if (!res.ok) {
    throw new ProviderError(`anthropic: HTTP ${res.status}`, res.status === 429 || res.status >= 500, res.status);
  }
  const data = await res.json();
  const text = data.content?.[0]?.text;
  if (typeof text !== "string") throw new ProviderError("anthropic: unexpected response shape", false);
  return { text };
};

// src/providers/mock.ts
import { readFileSync as readFileSync2 } from "fs";
import { join } from "path";
var mock = async (req) => {
  if (req.isJudge) return { text: "PASS" };
  if (req.caseId && req.mockDir) {
    try {
      return { text: readFileSync2(join(req.mockDir, "mocks", `${req.caseId}.txt`), "utf8") };
    } catch {
    }
  }
  return { text: `MOCK OUTPUT for model ${req.model}` };
};

// src/providers/openai-compat.ts
function openaiCompat(label, url, keyEnv) {
  return async (req) => {
    const key = process.env[keyEnv];
    if (!key) throw new ProviderError(`${keyEnv} is not set`, false);
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        signal: req.signal ?? null,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${key}`
        },
        body: JSON.stringify({
          model: req.model,
          max_tokens: req.maxTokens,
          temperature: req.temperature,
          messages: [{ role: "user", content: req.prompt }]
        })
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") throw err;
      throw new ProviderError(`${label}: network error`, true);
    }
    if (!res.ok) {
      throw new ProviderError(`${label}: HTTP ${res.status}`, res.status === 429 || res.status >= 500, res.status);
    }
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new ProviderError(`${label}: unexpected response shape`, false);
    return { text };
  };
}

// src/providers/openai.ts
var openai = openaiCompat(
  "openai",
  "https://api.openai.com/v1/chat/completions",
  "OPENAI_API_KEY"
);

// src/providers/openrouter.ts
var openrouter = openaiCompat(
  "openrouter",
  "https://openrouter.ai/api/v1/chat/completions",
  "OPENROUTER_API_KEY"
);

// src/providers/index.ts
var providers = {
  anthropic,
  openai,
  openrouter,
  mock
};

// src/assertions/index.ts
var ajv = new Ajv2020({ allErrors: false, strict: false });
var schemaCache = /* @__PURE__ */ new Map();
function stripFence(text) {
  const trimmed = text.trim();
  const match = trimmed.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n?```$/);
  return match ? match[1] : trimmed;
}
function parseJson(output) {
  try {
    return { ok: true, data: JSON.parse(stripFence(output)) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
async function runAssertion(spec, output, evalCase, timeoutMs) {
  switch (spec.type) {
    case "contains":
      return {
        type: spec.type,
        pass: output.includes(spec.value),
        message: output.includes(spec.value) ? void 0 : `contains: output lacks "${spec.value}"`
      };
    case "not_contains":
      return {
        type: spec.type,
        pass: !output.includes(spec.value),
        message: output.includes(spec.value) ? `not_contains: output includes "${spec.value}"` : void 0
      };
    case "icontains": {
      const pass = output.toLowerCase().includes(spec.value.toLowerCase());
      return {
        type: spec.type,
        pass,
        message: pass ? void 0 : `icontains: output lacks "${spec.value}"`
      };
    }
    case "regex": {
      let re;
      try {
        re = new RegExp(spec.value);
      } catch {
        return { type: spec.type, pass: false, message: `regex: invalid pattern ${spec.value}` };
      }
      const pass = re.test(output);
      return { type: spec.type, pass, message: pass ? void 0 : `regex: no match for ${spec.value}` };
    }
    case "json_valid": {
      const parsed = parseJson(output);
      return {
        type: spec.type,
        pass: parsed.ok,
        message: parsed.ok ? void 0 : `json_valid: ${parsed.error}`
      };
    }
    case "json_schema": {
      const parsed = parseJson(output);
      if (!parsed.ok) {
        return { type: spec.type, pass: false, message: `json_schema: output is not JSON` };
      }
      const schemaPath = resolve2(evalCase.baseDir, spec.schema_file);
      let validate = schemaCache.get(schemaPath);
      if (!validate) {
        try {
          validate = ajv.compile(JSON.parse(readFileSync3(schemaPath, "utf8")));
          schemaCache.set(schemaPath, validate);
        } catch (err) {
          return {
            type: spec.type,
            pass: false,
            message: `json_schema: cannot load schema ${spec.schema_file} (${err.message})`
          };
        }
      }
      const pass = validate(parsed.data);
      if (pass) return { type: spec.type, pass: true };
      const first = validate.errors?.[0];
      const detail = first ? `${first.instancePath || "/"} ${first.message ?? "invalid"}`.trim() : "does not match schema";
      return { type: spec.type, pass: false, message: `json_schema: ${detail}` };
    }
    case "max_chars": {
      const pass = output.length <= spec.value;
      return {
        type: spec.type,
        pass,
        message: pass ? void 0 : `max_chars: ${output.length} > ${spec.value}`
      };
    }
    case "llm_judge": {
      const providerId = spec.provider ?? evalCase.provider;
      return runJudge(
        spec.rubric,
        output,
        providers[providerId],
        providerId,
        spec.model ?? evalCase.model,
        evalCase,
        timeoutMs
      );
    }
  }
}

// src/runner.ts
var DEFAULT_MAX_CASES = 50;
var DEFAULT_CONCURRENCY = 4;
var DEFAULT_TIMEOUT_MS = 6e4;
var MAX_RETRIES = 2;
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function completeWithRetry(evalCase, dryRun, timeoutMs) {
  const providerId = dryRun ? "mock" : evalCase.provider;
  const provider = providers[providerId];
  let lastError = new Error("unreachable");
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const result = await provider({
        model: evalCase.model,
        prompt: evalCase.prompt,
        temperature: evalCase.temperature,
        maxTokens: evalCase.maxTokens,
        signal: controller.signal,
        caseId: evalCase.id,
        mockDir: evalCase.baseDir
      });
      return result.text;
    } catch (err) {
      lastError = err instanceof Error && err.name === "AbortError" ? new Error(`timed out after ${timeoutMs} ms`) : err;
      const retryable = err instanceof ProviderError && err.retryable;
      if (!retryable || attempt === MAX_RETRIES) throw lastError;
      await sleep(500 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}
async function runCase(evalCase, options) {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const provider = options.dryRun ? "mock" : evalCase.provider;
  let output;
  try {
    output = await completeWithRetry(evalCase, options.dryRun ?? false, timeoutMs);
  } catch (err) {
    return {
      id: evalCase.id,
      provider,
      model: evalCase.model,
      pass: false,
      assertions: [],
      error: err.message,
      durationMs: Date.now() - started
    };
  }
  const judgeCase = options.dryRun ? { ...evalCase, provider: "mock" } : evalCase;
  const assertions = [];
  for (const spec of judgeCase.assertions) {
    assertions.push(await runAssertion(spec, output, judgeCase, timeoutMs));
  }
  return {
    id: evalCase.id,
    provider,
    model: evalCase.model,
    pass: assertions.every((a) => a.pass),
    assertions,
    durationMs: Date.now() - started
  };
}
async function runSuite(cases, options = {}) {
  const maxCases = options.maxCases ?? DEFAULT_MAX_CASES;
  if (cases.length > maxCases) {
    throw new ConfigError(
      `${cases.length} cases exceed the max_cases cap of ${maxCases}. Raise max_cases if intentional.`
    );
  }
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const results = new Array(cases.length);
  let next = 0;
  async function worker() {
    for (; ; ) {
      const index = next++;
      if (index >= cases.length) return;
      results[index] = await runCase(cases[index], options);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, worker));
  const passed = results.filter((r) => r.pass).length;
  const total = results.length;
  return {
    cases: results,
    passed,
    failed: total - passed,
    total,
    passRate: total === 0 ? 0 : Math.round(passed / total * 1e3) / 10
  };
}

// src/cli.ts
var HELP = `evalgate \u2014 LLM prompt eval gate

Usage:
  evalgate run [options]

Options:
  --config <glob>        Eval file glob (default: evals/**/*.eval.yaml)
  --dry-run              Use the mock provider, zero API cost
  --min-pass-rate <n>    Gate threshold in percent (default: 100)
  --max-cases <n>        Cost cap on cases per run (default: ${DEFAULT_MAX_CASES})
  --json                 Print machine-readable results
  -h, --help             Show this help

Exit codes: 0 gate passed \xB7 1 runtime/config error \xB7 2 gate failed
`;
function parseArgs(argv) {
  const flags = {
    config: "evals/**/*.eval.yaml",
    dryRun: false,
    minPassRate: 100,
    maxCases: DEFAULT_MAX_CASES,
    json: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--config":
        flags.config = argv[++i] ?? flags.config;
        break;
      case "--dry-run":
        flags.dryRun = true;
        break;
      case "--min-pass-rate":
        flags.minPassRate = Number(argv[++i]);
        break;
      case "--max-cases":
        flags.maxCases = Number(argv[++i]);
        break;
      case "--json":
        flags.json = true;
        break;
      default:
        throw new ConfigError(`Unknown flag: ${arg} (see evalgate --help)`);
    }
  }
  if (Number.isNaN(flags.minPassRate) || Number.isNaN(flags.maxCases)) {
    throw new ConfigError("--min-pass-rate and --max-cases require numbers");
  }
  return flags;
}
async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    process.stdout.write(HELP);
    return 0;
  }
  if (argv[0] !== "run") {
    process.stderr.write(`evalgate: unknown command "${argv[0]}"

${HELP}`);
    return 1;
  }
  const flags = parseArgs(argv.slice(1));
  const cases = await loadConfig(flags.config);
  const result = await runSuite(cases, { dryRun: flags.dryRun, maxCases: flags.maxCases });
  const gateInfo = gate(result, flags.minPassRate);
  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          passRate: result.passRate,
          passed: result.passed,
          failed: result.failed,
          total: result.total,
          gate: gateInfo,
          cases: result.cases
        },
        null,
        2
      ) + "\n"
    );
  } else {
    process.stdout.write(renderConsole(result, gateInfo) + "\n");
  }
  return gateInfo.passed ? 0 : 2;
}
main().then((code) => {
  process.exitCode = code;
}).catch((err) => {
  const message = err instanceof ConfigError ? err.message : `evalgate: ${err.message}`;
  process.stderr.write(message + "\n");
  process.exitCode = 1;
});
