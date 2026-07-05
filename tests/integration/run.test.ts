import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { gate, renderMarkdown } from "../../src/report.js";
import { runSuite } from "../../src/runner.js";

const EXAMPLES = fileURLToPath(new URL("../../examples/evals/*.eval.yaml", import.meta.url));
const SELFTEST = fileURLToPath(new URL("../../examples/selftest/*.eval.yaml", import.meta.url));

describe("full dry-run over examples/", () => {
  it("passes every case with the mock provider and snapshots the report", async () => {
    const cases = await loadConfig(EXAMPLES);
    expect(cases).toHaveLength(2);
    const result = await runSuite(cases, { dryRun: true });
    expect(result.passed).toBe(2);
    expect(result.passRate).toBe(100);
    const md = renderMarkdown(result, gate(result, 100));
    expect(md).toMatchSnapshot();
    expect(md).toContain("Gate: min_pass_rate 100 -> PASSED");
  });

  it("selftest suite passes without dry-run (defaults to mock provider)", async () => {
    const cases = await loadConfig(SELFTEST);
    const result = await runSuite(cases, {});
    expect(result.passed).toBe(result.total);
  });

  it("keeps results in input order despite concurrency", async () => {
    const cases = await loadConfig(EXAMPLES);
    const result = await runSuite(cases, { dryRun: true });
    expect(result.cases.map((c) => c.id)).toEqual(cases.map((c) => c.id));
  });

  it("enforces the max_cases cost cap", async () => {
    const cases = await loadConfig(EXAMPLES);
    await expect(runSuite(cases, { dryRun: true, maxCases: 1 })).rejects.toThrow(/max_cases cap/);
  });

  it("fails the gate when an assertion regresses", async () => {
    const cases = await loadConfig(EXAMPLES);
    // Sabotage: demand a string the canned output does not contain.
    cases[0]!.assertions = [{ type: "contains", value: "THIS STRING IS ABSENT" }];
    const result = await runSuite(cases, { dryRun: true });
    expect(result.failed).toBe(1);
    const info = gate(result, 100);
    expect(info.passed).toBe(false);
    expect(renderMarkdown(result, info)).toContain("FAIL");
  });
});
