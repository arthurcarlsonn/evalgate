import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import fg from "fast-glob";
import { parse } from "yaml";
import { z } from "zod";
import { ConfigError, type ResolvedCase } from "./types.js";

const providerSchema = z.enum(["anthropic", "openai", "openrouter", "mock"]);

const assertionSchema = z.discriminatedUnion("type", [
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
    model: z.string().optional(),
  }),
]);

const caseSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9._-]+$/, "case id must be alphanumeric with . _ -"),
  prompt: z.string().optional(),
  prompt_file: z.string().optional(),
  vars: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
  provider: providerSchema.optional(),
  model: z.string().optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  assert: z.array(assertionSchema).min(1),
});

const fileSchema = z.object({
  defaults: z
    .object({
      provider: providerSchema.default("anthropic"),
      model: z.string().default("claude-haiku-4-5"),
      temperature: z.number().min(0).max(2).default(0),
      max_tokens: z.number().int().positive().default(1024),
    })
    .default({}),
  cases: z.array(caseSchema).min(1),
});

const VAR_RE = /\{\{\s*([a-zA-Z0-9._-]+)\s*\}\}/g;

function substitute(template: string, vars: Record<string, unknown>, where: string): string {
  const out = template.replace(VAR_RE, (_, name: string) => {
    if (!(name in vars)) {
      throw new ConfigError(`${where}: unknown variable {{${name}}} (not defined in vars)`);
    }
    return String(vars[name]);
  });
  return out;
}

export function loadEvalFile(filePath: string): ResolvedCase[] {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    throw new ConfigError(`${filePath}: cannot read file`);
  }

  let data: unknown;
  try {
    data = parse(raw);
  } catch (err) {
    throw new ConfigError(`${filePath}: invalid YAML — ${(err as Error).message}`);
  }

  const parsed = fileSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new ConfigError(`${filePath}: ${issue.path.join(".")} — ${issue.message}`);
  }

  const { defaults, cases } = parsed.data;
  const baseDir = dirname(filePath);
  const seen = new Set<string>();

  return cases.map((c) => {
    const where = `${filePath} (case "${c.id}")`;
    if (seen.has(c.id)) throw new ConfigError(`${where}: duplicate case id`);
    seen.add(c.id);

    if (c.prompt !== undefined && c.prompt_file !== undefined) {
      throw new ConfigError(`${where}: prompt and prompt_file are mutually exclusive`);
    }
    let template: string;
    if (c.prompt !== undefined) {
      template = c.prompt;
    } else if (c.prompt_file !== undefined) {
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
      baseDir,
    };
  });
}

export async function loadConfig(pattern: string): Promise<ResolvedCase[]> {
  const files = await fg(pattern, { dot: false, absolute: true });
  files.sort();
  if (files.length === 0) {
    throw new ConfigError(`No eval files matched: ${pattern}`);
  }
  const cases = files.flatMap((f) => loadEvalFile(f));
  const ids = new Set<string>();
  for (const c of cases) {
    if (ids.has(c.id)) throw new ConfigError(`Duplicate case id across files: "${c.id}"`);
    ids.add(c.id);
  }
  return cases;
}
