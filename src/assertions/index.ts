import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { runJudge } from "../judge.js";
import { providers } from "../providers/index.js";
import type { AssertionResult, AssertionSpec, ResolvedCase } from "../types.js";

const ajv = new Ajv2020({ allErrors: false, strict: false });
const schemaCache = new Map<string, ReturnType<typeof ajv.compile>>();

/** Strip one leading/trailing Markdown code fence, if present. */
export function stripFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n?```$/);
  return match ? match[1]! : trimmed;
}

function parseJson(output: string): { ok: true; data: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, data: JSON.parse(stripFence(output)) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function runAssertion(
  spec: AssertionSpec,
  output: string,
  evalCase: ResolvedCase,
  timeoutMs: number,
): Promise<AssertionResult> {
  switch (spec.type) {
    case "contains":
      return {
        type: spec.type,
        pass: output.includes(spec.value),
        message: output.includes(spec.value) ? undefined : `contains: output lacks "${spec.value}"`,
      };
    case "not_contains":
      return {
        type: spec.type,
        pass: !output.includes(spec.value),
        message: output.includes(spec.value)
          ? `not_contains: output includes "${spec.value}"`
          : undefined,
      };
    case "icontains": {
      const pass = output.toLowerCase().includes(spec.value.toLowerCase());
      return {
        type: spec.type,
        pass,
        message: pass ? undefined : `icontains: output lacks "${spec.value}"`,
      };
    }
    case "regex": {
      let re: RegExp;
      try {
        re = new RegExp(spec.value);
      } catch {
        return { type: spec.type, pass: false, message: `regex: invalid pattern ${spec.value}` };
      }
      const pass = re.test(output);
      return { type: spec.type, pass, message: pass ? undefined : `regex: no match for ${spec.value}` };
    }
    case "json_valid": {
      const parsed = parseJson(output);
      return {
        type: spec.type,
        pass: parsed.ok,
        message: parsed.ok ? undefined : `json_valid: ${parsed.error}`,
      };
    }
    case "json_schema": {
      const parsed = parseJson(output);
      if (!parsed.ok) {
        return { type: spec.type, pass: false, message: `json_schema: output is not JSON` };
      }
      const schemaPath = resolve(evalCase.baseDir, spec.schema_file);
      let validate = schemaCache.get(schemaPath);
      if (!validate) {
        try {
          validate = ajv.compile(JSON.parse(readFileSync(schemaPath, "utf8")));
          schemaCache.set(schemaPath, validate);
        } catch (err) {
          return {
            type: spec.type,
            pass: false,
            message: `json_schema: cannot load schema ${spec.schema_file} (${(err as Error).message})`,
          };
        }
      }
      const pass = validate(parsed.data) as boolean;
      if (pass) return { type: spec.type, pass: true };
      const first = validate.errors?.[0];
      const detail = first
        ? `${first.instancePath || "/"} ${first.message ?? "invalid"}`.trim()
        : "does not match schema";
      return { type: spec.type, pass: false, message: `json_schema: ${detail}` };
    }
    case "max_chars": {
      const pass = output.length <= spec.value;
      return {
        type: spec.type,
        pass,
        message: pass ? undefined : `max_chars: ${output.length} > ${spec.value}`,
      };
    }
    case "llm_judge": {
      const providerId = spec.provider ?? evalCase.provider;
      return runJudge(
        spec.rubric,
        output,
        providers[providerId],
        providerId,
        spec.model ?? evalCase.model,
        evalCase,
        timeoutMs,
      );
    }
  }
}
