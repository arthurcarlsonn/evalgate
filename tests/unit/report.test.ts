import { describe, expect, it } from "vitest";
import { COMMENT_MARKER, gate, renderComment, renderMarkdown } from "../../src/report.js";
import type { SuiteResult } from "../../src/types.js";

const suite: SuiteResult = {
  cases: [
    {
      id: "refund-policy-tone",
      provider: "anthropic",
      model: "claude-haiku-4-5",
      pass: true,
      assertions: [{ type: "contains", pass: true }],
      durationMs: 900,
    },
    {
      id: "product-extraction-json",
      provider: "anthropic",
      model: "claude-haiku-4-5",
      pass: false,
      assertions: [
        { type: "json_valid", pass: true },
        { type: "json_schema", pass: false, message: 'json_schema: / must have required property "price"' },
      ],
      durationMs: 1200,
    },
  ],
  passed: 1,
  failed: 1,
  total: 2,
  passRate: 50,
};

describe("renderMarkdown", () => {
  it("renders the PRD table shape", () => {
    const md = renderMarkdown(suite, gate(suite, 100));
    expect(md).toContain("## evalgate: 1/2 passed (50%)");
    expect(md).toContain("| Case | Provider/Model | Result | Failed assertion |");
    expect(md).toContain("| refund-policy-tone | anthropic/claude-haiku-4-5 | PASS |  |");
    expect(md).toContain("| product-extraction-json | anthropic/claude-haiku-4-5 | FAIL | json_schema:");
    expect(md).toContain("Gate: min_pass_rate 100 -> FAILED");
  });

  it("reports PASSED when the gate is met", () => {
    const md = renderMarkdown(suite, gate(suite, 50));
    expect(md).toContain("Gate: min_pass_rate 50 -> PASSED");
  });

  it("shows transport errors in the failure column", () => {
    const errored: SuiteResult = {
      ...suite,
      cases: [
        {
          id: "x",
          provider: "openai",
          model: "gpt-x",
          pass: false,
          assertions: [],
          error: "timed out after 60000 ms",
          durationMs: 60000,
        },
      ],
    };
    expect(renderMarkdown(errored, gate(errored, 100))).toContain("error: timed out");
  });
});

describe("renderComment", () => {
  it("prefixes the sticky marker", () => {
    expect(renderComment(suite, gate(suite, 100)).startsWith(COMMENT_MARKER)).toBe(true);
  });
});
