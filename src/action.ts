import * as core from "@actions/core";
import { loadConfig } from "./config.js";
import { postStickyComment } from "./github.js";
import { KEY_ENV } from "./providers/index.js";
import { gate, renderComment, renderMarkdown } from "./report.js";
import { runSuite, DEFAULT_MAX_CASES } from "./runner.js";
import { ConfigError } from "./types.js";

async function main(): Promise<void> {
  // Mask any provider key that exists, before anything can log.
  for (const envName of Object.values(KEY_ENV)) {
    const value = process.env[envName];
    if (value) core.setSecret(value);
  }

  const configGlob = core.getInput("config") || "evals/**/*.eval.yaml";
  const minPassRate = Number(core.getInput("min_pass_rate") || "100");
  const comment = (core.getInput("comment") || "true") !== "false";
  const maxCases = Number(core.getInput("max_cases") || String(DEFAULT_MAX_CASES));
  const failOnMissingKey = (core.getInput("fail_on_missing_key") || "true") !== "false";

  const cases = await loadConfig(configGlob);

  const missingKeys = new Set<string>();
  for (const c of cases) {
    if (c.provider !== "mock" && !process.env[KEY_ENV[c.provider]]) {
      missingKeys.add(KEY_ENV[c.provider]);
    }
    for (const a of c.assertions) {
      if (a.type === "llm_judge" && a.provider && a.provider !== "mock") {
        if (!process.env[KEY_ENV[a.provider]]) missingKeys.add(KEY_ENV[a.provider]);
      }
    }
  }
  if (missingKeys.size > 0) {
    const message = `Missing provider key(s): ${[...missingKeys].join(", ")}`;
    if (failOnMissingKey) {
      core.setFailed(message);
      return;
    }
    core.warning(`${message} — affected cases will fail at runtime`);
  }

  const result = await runSuite(cases, { maxCases });
  const gateInfo = gate(result, minPassRate);
  const markdown = renderMarkdown(result, gateInfo);

  core.setOutput("pass_rate", String(result.passRate));
  core.setOutput("passed", String(result.passed));
  core.setOutput("failed", String(result.failed));
  core.setOutput("total", String(result.total));

  await core.summary.addRaw(markdown).write();
  core.info(markdown);

  if (comment) {
    try {
      await postStickyComment(renderComment(result, gateInfo));
    } catch (err) {
      core.warning(`evalgate: could not post PR comment: ${(err as Error).message}`);
    }
  }

  if (!gateInfo.passed) {
    core.setFailed(
      `Gate failed: pass rate ${result.passRate}% is below min_pass_rate ${minPassRate}`,
    );
  }
}

main().catch((err) => {
  core.setFailed(err instanceof ConfigError ? err.message : `evalgate: ${(err as Error).message}`);
});
