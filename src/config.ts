import { ConfigSchema, type EtoroConfig } from "./types/config.js";

/** Global flags consumed by config loading (current + deprecated aliases). */
export const CONFIG_FLAGS = [
  "--public-key",
  "--private-key",
  "--environment",
  "--api-key", // deprecated alias for --public-key
  "--user-key", // deprecated alias for --private-key
] as const;

function parseCliArgs(argv: readonly string[]): Record<string, string> {
  const args: Record<string, string> = {};

  for (let i = 0; i < argv.length; i++) {
    for (const flag of CONFIG_FLAGS) {
      if (argv[i] === flag && i + 1 < argv.length) {
        args[flag] = argv[i + 1];
        i++;
        break;
      }

      if (argv[i].startsWith(`${flag}=`)) {
        args[flag] = argv[i].slice(flag.length + 1);
        break;
      }
    }
  }

  return args;
}

function warnDeprecated(oldName: string, newName: string): void {
  process.stderr.write(`[etoro-agent] ${oldName} is deprecated; use ${newName} instead.\n`);
}

/** Resolve a value from new name first, falling back to a deprecated name (with a warning). */
function resolve(
  primary: string | undefined,
  legacy: string | undefined,
  legacyName: string,
  newName: string,
): string | undefined {
  if (primary) return primary;
  if (legacy) {
    warnDeprecated(legacyName, newName);
    return legacy;
  }
  return undefined;
}

export function loadConfig(): EtoroConfig {
  const cliArgs = parseCliArgs(process.argv);
  const env = process.env;

  // Precedence: CLI flag > deprecated CLI flag > env var > deprecated env var
  const publicKey =
    resolve(cliArgs["--public-key"], cliArgs["--api-key"], "--api-key", "--public-key") ??
    resolve(env.ETORO_PUBLIC_KEY, env.ETORO_API_KEY, "ETORO_API_KEY", "ETORO_PUBLIC_KEY") ??
    "";
  const privateKey =
    resolve(cliArgs["--private-key"], cliArgs["--user-key"], "--user-key", "--private-key") ??
    resolve(env.ETORO_PRIVATE_KEY, env.ETORO_USER_KEY, "ETORO_USER_KEY", "ETORO_PRIVATE_KEY") ??
    "";

  const raw = {
    publicKey,
    privateKey,
    environment: cliArgs["--environment"] ?? env.ETORO_ENVIRONMENT ?? undefined,
  };

  try {
    return ConfigSchema.parse(raw);
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") {
      const zodError = error as unknown as { issues: Array<{ message: string; path: (string | number)[] }> };
      const messages = zodError.issues
        .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
        .join("\n");
      throw new Error(`Invalid configuration:\n${messages}`, { cause: error });
    }
    throw error;
  }
}
