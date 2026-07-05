import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, loadEvalFile } from "../../src/config.js";
import { ConfigError } from "../../src/types.js";

function tempEval(yaml: string, extra?: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "evalgate-"));
  const file = join(dir, "test.eval.yaml");
  writeFileSync(file, yaml);
  for (const [rel, content] of Object.entries(extra ?? {})) {
    const path = join(dir, rel);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, content);
  }
  return file;
}

describe("loadEvalFile", () => {
  it("parses a valid file with defaults and overrides", () => {
    const file = tempEval(`
defaults:
  provider: mock
  model: base-model
cases:
  - id: one
    prompt: "Hello {{name}}"
    vars: { name: World }
    assert:
      - type: contains
        value: Hello
  - id: two
    prompt: "Hi"
    provider: openai
    model: gpt-x
    temperature: 0.5
    max_tokens: 99
    assert:
      - type: max_chars
        value: 10
`);
    const cases = loadEvalFile(file);
    expect(cases).toHaveLength(2);
    expect(cases[0]).toMatchObject({
      id: "one",
      prompt: "Hello World",
      provider: "mock",
      model: "base-model",
      temperature: 0,
      maxTokens: 1024,
    });
    expect(cases[1]).toMatchObject({
      provider: "openai",
      model: "gpt-x",
      temperature: 0.5,
      maxTokens: 99,
    });
  });

  it("rejects a case with neither prompt nor prompt_file", () => {
    const file = tempEval(`
cases:
  - id: bad
    assert: [{ type: json_valid }]
`);
    expect(() => loadEvalFile(file)).toThrow(/one of prompt or prompt_file is required/);
  });

  it("rejects prompt and prompt_file together", () => {
    const file = tempEval(`
cases:
  - id: bad
    prompt: hi
    prompt_file: x.md
    assert: [{ type: json_valid }]
`);
    expect(() => loadEvalFile(file)).toThrow(/mutually exclusive/);
  });

  it("rejects unknown variables with the case referenced", () => {
    const file = tempEval(`
cases:
  - id: vars-case
    prompt: "Hello {{missing}}"
    assert: [{ type: json_valid }]
`);
    expect(() => loadEvalFile(file)).toThrow(/vars-case.*unknown variable \{\{missing\}\}/);
  });

  it("rejects unknown assertion types", () => {
    const file = tempEval(`
cases:
  - id: bad
    prompt: hi
    assert: [{ type: sentiment, value: positive }]
`);
    expect(() => loadEvalFile(file)).toThrow(ConfigError);
  });

  it("loads prompt_file relative to the eval file and substitutes vars", () => {
    const file = tempEval(
      `
cases:
  - id: filecase
    prompt_file: prompts/p.md
    vars: { thing: serum }
    assert: [{ type: contains, value: serum }]
`,
      { "prompts/p.md": "Describe the {{thing}}." },
    );
    expect(loadEvalFile(file)[0]!.prompt).toBe("Describe the serum.");
  });

  it("rejects duplicate case ids", () => {
    const file = tempEval(`
cases:
  - id: dup
    prompt: a
    assert: [{ type: json_valid }]
  - id: dup
    prompt: b
    assert: [{ type: json_valid }]
`);
    expect(() => loadEvalFile(file)).toThrow(/duplicate case id/);
  });
});

describe("loadConfig", () => {
  it("errors when the glob matches nothing", async () => {
    await expect(loadConfig("/nonexistent/**/*.eval.yaml")).rejects.toThrow(/No eval files/);
  });
});
