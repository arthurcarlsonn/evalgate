import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Provider } from "../types.js";

/**
 * Offline provider for dry-runs and tests. Judge calls answer PASS; case
 * calls return mocks/<case-id>.txt next to the eval file when present,
 * else a fixed string.
 */
export const mock: Provider = async (req) => {
  if (req.isJudge) return { text: "PASS" };
  if (req.caseId && req.mockDir) {
    try {
      return { text: readFileSync(join(req.mockDir, "mocks", `${req.caseId}.txt`), "utf8") };
    } catch {
      // fall through to the fixed string
    }
  }
  return { text: `MOCK OUTPUT for model ${req.model}` };
};
