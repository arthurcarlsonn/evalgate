import { describe, expect, it } from "vitest";
import { buildJudgePrompt, parseVerdict, runJudge } from "../../src/judge.js";
import { ProviderError, type ResolvedCase } from "../../src/types.js";

describe("parseVerdict", () => {
  it("accepts PASS with whitespace", () => {
    expect(parseVerdict("  PASS  ")).toEqual({ pass: true });
    expect(parseVerdict("pass")).toEqual({ pass: true });
  });
  it("extracts the FAIL reason", () => {
    expect(parseVerdict("FAIL: tone is rude")).toEqual({ pass: false, message: "tone is rude" });
  });
  it("treats anything else as FAIL with an unrecognized-verdict message", () => {
    const verdict = parseVerdict("The response seems fine to me!");
    expect(verdict.pass).toBe(false);
    expect(verdict.message).toContain("unrecognized verdict");
  });
});

describe("buildJudgePrompt", () => {
  it("embeds rubric and output with the exact-answer instruction", () => {
    const prompt = buildJudgePrompt("be polite", "hello there");
    expect(prompt).toContain("RUBRIC: be polite");
    expect(prompt).toContain("hello there");
    expect(prompt).toContain("Answer with exactly PASS or FAIL");
  });
});

describe("runJudge", () => {
  const c: ResolvedCase = {
    id: "t",
    prompt: "p",
    provider: "mock",
    model: "m",
    temperature: 0,
    maxTokens: 10,
    assertions: [],
    baseDir: "/tmp",
  };

  it("marks a judge transport error as failed with a distinct message", async () => {
    const boom = async () => {
      throw new ProviderError("anthropic: HTTP 500", true);
    };
    const result = await runJudge("rubric", "output", boom, "anthropic", "m", c, 5000);
    expect(result.pass).toBe(false);
    expect(result.message).toContain("llm_judge errored");
    expect(result.message).toContain("anthropic/m");
  });

  it("passes verdicts through the provided judge model", async () => {
    const judge = async () => ({ text: "FAIL: invented a policy" });
    const result = await runJudge("rubric", "output", judge, "mock", "m", c, 5000);
    expect(result.pass).toBe(false);
    expect(result.message).toContain("invented a policy");
  });
});
