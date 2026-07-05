import { loadConfig } from "./config.js";
import { gate, renderConsole } from "./report.js";
import { runSuite, DEFAULT_MAX_CASES } from "./runner.js";
import { ConfigError } from "./types.js";

const HELP = `evalgate — LLM prompt eval gate

Usage:
  evalgate run [options]

Options:
  --config <glob>        Eval file glob (default: evals/**/*.eval.yaml)
  --dry-run              Use the mock provider, zero API cost
  --min-pass-rate <n>    Gate threshold in percent (default: 100)
  --max-cases <n>        Cost cap on cases per run (default: ${DEFAULT_MAX_CASES})
  --json                 Print machine-readable results
  -h, --help             Show this help

Exit codes: 0 gate passed · 1 runtime/config error · 2 gate failed
`;

interface Flags {
  config: string;
  dryRun: boolean;
  minPassRate: number;
  maxCases: number;
  json: boolean;
}

function parseArgs(argv: string[]): Flags {
  const flags: Flags = {
    config: "evals/**/*.eval.yaml",
    dryRun: false,
    minPassRate: 100,
    maxCases: DEFAULT_MAX_CASES,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    switch (arg) {
      case "--config":
        flags.config = argv[++i] ?? flags.config;
        break;
      case "--dry-run":
        flags.dryRun = true;
        break;
      case "--min-pass-rate":
        flags.minPassRate = Number(argv[++i]);
        break;
      case "--max-cases":
        flags.maxCases = Number(argv[++i]);
        break;
      case "--json":
        flags.json = true;
        break;
      default:
        throw new ConfigError(`Unknown flag: ${arg} (see evalgate --help)`);
    }
  }
  if (Number.isNaN(flags.minPassRate) || Number.isNaN(flags.maxCases)) {
    throw new ConfigError("--min-pass-rate and --max-cases require numbers");
  }
  return flags;
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    process.stdout.write(HELP);
    return 0;
  }
  if (argv[0] !== "run") {
    process.stderr.write(`evalgate: unknown command "${argv[0]}"\n\n${HELP}`);
    return 1;
  }

  const flags = parseArgs(argv.slice(1));
  const cases = await loadConfig(flags.config);
  const result = await runSuite(cases, { dryRun: flags.dryRun, maxCases: flags.maxCases });
  const gateInfo = gate(result, flags.minPassRate);

  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          passRate: result.passRate,
          passed: result.passed,
          failed: result.failed,
          total: result.total,
          gate: gateInfo,
          cases: result.cases,
        },
        null,
        2,
      ) + "\n",
    );
  } else {
    process.stdout.write(renderConsole(result, gateInfo) + "\n");
  }

  return gateInfo.passed ? 0 : 2;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    const message = err instanceof ConfigError ? err.message : `evalgate: ${(err as Error).message}`;
    process.stderr.write(message + "\n");
    process.exitCode = 1;
  });
