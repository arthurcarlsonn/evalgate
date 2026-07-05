import { runAssertion } from "./assertions/index.js";
import { providers } from "./providers/index.js";
import {
  ConfigError,
  ProviderError,
  type AssertionResult,
  type CaseResult,
  type ResolvedCase,
  type RunOptions,
  type SuiteResult,
} from "./types.js";

export const DEFAULT_MAX_CASES = 50;
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_TIMEOUT_MS = 60000;
const MAX_RETRIES = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function completeWithRetry(
  evalCase: ResolvedCase,
  dryRun: boolean,
  timeoutMs: number,
): Promise<string> {
  const providerId = dryRun ? "mock" : evalCase.provider;
  const provider = providers[providerId];

  let lastError: Error = new Error("unreachable");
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
        mockDir: evalCase.baseDir,
      });
      return result.text;
    } catch (err) {
      lastError =
        err instanceof Error && err.name === "AbortError"
          ? new Error(`timed out after ${timeoutMs} ms`)
          : (err as Error);
      const retryable = err instanceof ProviderError && err.retryable;
      if (!retryable || attempt === MAX_RETRIES) throw lastError;
      await sleep(500 * 2 ** attempt); // exponential backoff on 429/5xx
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

async function runCase(
  evalCase: ResolvedCase,
  options: RunOptions,
): Promise<CaseResult> {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const provider = options.dryRun ? "mock" : evalCase.provider;

  let output: string;
  try {
    output = await completeWithRetry(evalCase, options.dryRun ?? false, timeoutMs);
  } catch (err) {
    return {
      id: evalCase.id,
      provider,
      model: evalCase.model,
      pass: false,
      assertions: [],
      error: (err as Error).message,
      durationMs: Date.now() - started,
    };
  }

  const judgeCase = options.dryRun ? { ...evalCase, provider: "mock" as const } : evalCase;
  const assertions: AssertionResult[] = [];
  for (const spec of judgeCase.assertions) {
    assertions.push(await runAssertion(spec, output, judgeCase, timeoutMs));
  }

  return {
    id: evalCase.id,
    provider,
    model: evalCase.model,
    pass: assertions.every((a) => a.pass),
    assertions,
    durationMs: Date.now() - started,
  };
}

export async function runSuite(cases: ResolvedCase[], options: RunOptions = {}): Promise<SuiteResult> {
  const maxCases = options.maxCases ?? DEFAULT_MAX_CASES;
  if (cases.length > maxCases) {
    throw new ConfigError(
      `${cases.length} cases exceed the max_cases cap of ${maxCases}. Raise max_cases if intentional.`,
    );
  }

  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const results: CaseResult[] = new Array(cases.length);
  let next = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = next++;
      if (index >= cases.length) return;
      results[index] = await runCase(cases[index]!, options);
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
    passRate: total === 0 ? 0 : Math.round((passed / total) * 1000) / 10,
  };
}
