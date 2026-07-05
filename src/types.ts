export type ProviderId = "anthropic" | "openai" | "openrouter" | "mock";

export interface ProviderRequest {
  model: string;
  prompt: string;
  temperature: number;
  maxTokens: number;
  signal?: AbortSignal;
  /** Set for the main case call; the mock provider uses it to find canned output. */
  caseId?: string;
  /** Directory holding mocks/<case-id>.txt (the eval file's directory). */
  mockDir?: string;
  /** True when this request is an llm_judge call (mock answers PASS). */
  isJudge?: boolean;
}

export interface ProviderResult {
  text: string;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
    public readonly status?: number,
  ) {
    super(message);
  }
}

export type Provider = (req: ProviderRequest) => Promise<ProviderResult>;

export type AssertionSpec =
  | { type: "contains"; value: string }
  | { type: "not_contains"; value: string }
  | { type: "icontains"; value: string }
  | { type: "regex"; value: string }
  | { type: "json_valid" }
  | { type: "json_schema"; schema_file: string }
  | { type: "max_chars"; value: number }
  | {
      type: "llm_judge";
      rubric: string;
      provider?: ProviderId;
      model?: string;
    };

export interface ResolvedCase {
  id: string;
  prompt: string;
  provider: ProviderId;
  model: string;
  temperature: number;
  maxTokens: number;
  assertions: AssertionSpec[];
  /** Directory of the eval file, for schema_file and mock resolution. */
  baseDir: string;
}

export interface AssertionResult {
  type: string;
  pass: boolean;
  message?: string;
}

export interface CaseResult {
  id: string;
  provider: ProviderId;
  model: string;
  pass: boolean;
  assertions: AssertionResult[];
  /** Transport/runtime error that prevented assertions from running. */
  error?: string;
  durationMs: number;
}

export interface SuiteResult {
  cases: CaseResult[];
  passed: number;
  failed: number;
  total: number;
  passRate: number;
}

export interface RunOptions {
  dryRun?: boolean;
  maxCases?: number;
  concurrency?: number;
  timeoutMs?: number;
}

/** User-facing failure (bad config, cap exceeded). Message only, no stack. */
export class ConfigError extends Error {}
