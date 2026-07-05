import type { SuiteResult } from "./types.js";

export const COMMENT_MARKER = "<!-- evalgate-report -->";

export interface GateInfo {
  minPassRate: number;
  passed: boolean;
}

export function gate(result: SuiteResult, minPassRate: number): GateInfo {
  return { minPassRate, passed: result.passRate >= minPassRate };
}

function failureNote(result: SuiteResult["cases"][number]): string {
  if (result.error) return `error: ${result.error}`;
  const firstFailed = result.assertions.find((a) => !a.pass);
  return firstFailed ? (firstFailed.message ?? firstFailed.type) : "";
}

export function renderMarkdown(result: SuiteResult, gateInfo: GateInfo): string {
  const lines: string[] = [];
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
    `Gate: min_pass_rate ${gateInfo.minPassRate} -> ${gateInfo.passed ? "PASSED" : "FAILED"}`,
  );
  return lines.join("\n");
}

export function renderComment(result: SuiteResult, gateInfo: GateInfo): string {
  return `${COMMENT_MARKER}\n${renderMarkdown(result, gateInfo)}`;
}

export function renderConsole(result: SuiteResult, gateInfo: GateInfo): string {
  return renderMarkdown(result, gateInfo);
}
