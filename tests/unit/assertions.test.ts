import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runAssertion, stripFence } from "../../src/assertions/index.js";
import type { AssertionSpec, ResolvedCase } from "../../src/types.js";

const baseCase: ResolvedCase = {
  id: "t",
  prompt: "p",
  provider: "mock",
  model: "m",
  temperature: 0,
  maxTokens: 100,
  assertions: [],
  baseDir: tmpdir(),
};

const run = (spec: AssertionSpec, output: string, c: ResolvedCase = baseCase) =>
  runAssertion(spec, output, c, 5000);

describe("string assertions", () => {
  it("contains pass/fail", async () => {
    expect((await run({ type: "contains", value: "30 days" }, "within 30 days")).pass).toBe(true);
    const fail = await run({ type: "contains", value: "30 days" }, "no refunds");
    expect(fail.pass).toBe(false);
    expect(fail.message).toContain('lacks "30 days"');
  });

  it("not_contains pass/fail", async () => {
    expect((await run({ type: "not_contains", value: "lifetime" }, "30 days")).pass).toBe(true);
    expect((await run({ type: "not_contains", value: "lifetime" }, "lifetime deal")).pass).toBe(false);
  });

  it("icontains is case-insensitive", async () => {
    expect((await run({ type: "icontains", value: "GlowLab" }, "welcome to GLOWLAB")).pass).toBe(true);
    expect((await run({ type: "icontains", value: "GlowLab" }, "nothing here")).pass).toBe(false);
  });

  it("regex pass/fail and invalid pattern", async () => {
    expect((await run({ type: "regex", value: "\\$\\d+" }, "costs $42")).pass).toBe(true);
    expect((await run({ type: "regex", value: "^X" }, "costs $42")).pass).toBe(false);
    expect((await run({ type: "regex", value: "(" }, "anything")).pass).toBe(false);
  });

  it("max_chars", async () => {
    expect((await run({ type: "max_chars", value: 5 }, "12345")).pass).toBe(true);
    const fail = await run({ type: "max_chars", value: 5 }, "123456");
    expect(fail.pass).toBe(false);
    expect(fail.message).toBe("max_chars: 6 > 5");
  });
});

describe("json assertions", () => {
  it("stripFence removes one code fence", () => {
    expect(stripFence('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripFence('{"a":1}')).toBe('{"a":1}');
  });

  it("json_valid accepts fenced JSON and rejects prose", async () => {
    expect((await run({ type: "json_valid" }, '```json\n{"ok":true}\n```')).pass).toBe(true);
    expect((await run({ type: "json_valid" }, "not json at all")).pass).toBe(false);
  });

  it("json_schema validates and reports readable failures", async () => {
    const dir = mkdtempSync(join(tmpdir(), "evalgate-schema-"));
    writeFileSync(
      join(dir, "s.json"),
      JSON.stringify({
        type: "object",
        required: ["price"],
        properties: { price: { type: "number" } },
      }),
    );
    const c = { ...baseCase, baseDir: dir };
    expect((await run({ type: "json_schema", schema_file: "s.json" }, '{"price": 42}', c)).pass).toBe(true);
    const fail = await run({ type: "json_schema", schema_file: "s.json" }, '{"name": "x"}', c);
    expect(fail.pass).toBe(false);
    expect(fail.message).toContain("required");
    const missing = await run({ type: "json_schema", schema_file: "nope.json" }, "{}", c);
    expect(missing.pass).toBe(false);
    expect(missing.message).toContain("cannot load schema");
  });
});

describe("llm_judge via mock provider", () => {
  it("passes when the judge answers PASS", async () => {
    const result = await run({ type: "llm_judge", rubric: "polite" }, "some output");
    expect(result.pass).toBe(true);
  });
});
