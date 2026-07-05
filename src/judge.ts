import type { AssertionResult, Provider, ProviderId, ResolvedCase } from "./types.js";

export function buildJudgePrompt(rubric: string, output: string): string {
  return [
    "You are a strict evaluator. Judge the RESPONSE against the RUBRIC.",
    "",
    `RUBRIC: ${rubric}`,
    "",
    "RESPONSE:",
    output,
    "",
    "Answer with exactly PASS or FAIL: <one line reason>. No other text.",
  ].join("\n");
}

export function parseVerdict(text: string): { pass: boolean; message?: string } {
  const trimmed = text.trim();
  if (trimmed.toUpperCase().startsWith("PASS")) return { pass: true };
  if (/^FAIL:?/i.test(trimmed)) {
    const reason = trimmed.replace(/^FAIL:?\s*/i, "").split("\n")[0] ?? "";
    return { pass: false, message: reason || "judge returned FAIL" };
  }
  return { pass: false, message: `judge returned unrecognized verdict: ${trimmed.slice(0, 80)}` };
}

export async function runJudge(
  rubric: string,
  output: string,
  judgeProvider: Provider,
  judgeProviderId: ProviderId,
  model: string,
  evalCase: ResolvedCase,
  timeoutMs: number,
): Promise<AssertionResult> {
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
      mockDir: evalCase.baseDir,
    });
    const verdict = parseVerdict(result.text);
    return {
      type: "llm_judge",
      pass: verdict.pass,
      ...(verdict.message ? { message: `llm_judge: ${verdict.message}` } : {}),
    };
  } catch (err) {
    // A judge transport error counts as failed, with a distinct message.
    return {
      type: "llm_judge",
      pass: false,
      message: `llm_judge errored (${judgeProviderId}/${model}): ${(err as Error).message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
