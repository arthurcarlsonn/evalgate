# NOTES

Assumptions made while building, per the operating rules.

## Naming

- **npm package is `@arthurcarlson/evalgate`** — `evalgate` was taken on npm (v3.2.0 by another author) and `eval-gate` was rejected by npm's typosquat guard ("name too similar"), so the spec's third fallback applies. The GitHub repo, Action reference (`arthurcarlsonn/evalgate@v1`), and bin name (`evalgate`) keep the original name. `npx @arthurcarlson/evalgate run` resolves the bin.

## Spec interpretation

- **No commander.** The dependency list is fixed and does not include a CLI framework, so flags are parsed by hand (the flag surface is 5 options).
- **"Line-referenced error messages"** are approximated as `file (case "id"): message`. True YAML line numbers require walking the CST; file + case id locates the problem unambiguously in practice.
- **`fail_on_missing_key: false`** logs a warning and lets affected cases fail at runtime with the per-provider "KEY is not set" error, rather than skipping them (skipping would silently shrink the denominator of the gate).
- **max_cases exceeded is an error**, not a truncation — a cost guard that silently drops cases would report a pass rate over a different suite than the repo defines.
- **Mock provider contract**: judge calls always answer `PASS`; case calls read `mocks/<case-id>.txt` relative to the eval file's directory, else return a fixed string. The provider interface carries optional `caseId`/`mockDir`/`isJudge` fields that only the mock uses.
- **Judge under `--dry-run`** routes to the mock provider too (a dry run must cost zero even when cases use llm_judge).
- **Retries wrap the case completion only**; judge calls are not retried (a judge transport error is already reported as a distinct failed assertion per spec).
- **Selftest** uses `examples/selftest/` with `provider: mock` in defaults, because the Action has no dry-run input per the fixed PRD interface, and `examples/evals/` must stay verbatim-per-PRD (anthropic defaults).
- **ncc bundle is unminified** for deterministic builds in the dist-freshness check and reviewable diffs.

## Left for Arthur (from the PRD)

1. Tag `v1.0.0`, move the `v1` major tag, publish the release to GitHub Marketplace (category: Continuous integration).
2. Dogfood in the Hailed repo with 5-10 real cases; screenshot a failing gate for the README and launch post.
