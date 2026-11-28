import { config } from "dotenv";
import { EtoroClient } from "../../src/client.js";
import { createPathResolver, type PathResolver } from "../../src/utils/path-resolver.js";
import type { EtoroConfig } from "../../src/types/config.js";

// Load .env from project root
config();

export function getTestConfig(): EtoroConfig | null {
  // eToro "public key" -> x-api-key, "private key" -> x-user-key.
  // Deprecated ETORO_API_KEY / ETORO_USER_KEY are still accepted.
  const publicKey = process.env.ETORO_PUBLIC_KEY ?? process.env.ETORO_API_KEY;
  const privateKey = process.env.ETORO_PRIVATE_KEY ?? process.env.ETORO_USER_KEY;

  if (!publicKey || !privateKey) {
    return null;
  }

  return {
    publicKey,
    privateKey,
    environment: (process.env.ETORO_ENVIRONMENT as "demo" | "real") ?? "demo",
  };
}

export function createTestClient(): { client: EtoroClient; paths: PathResolver } | null {
  const testConfig = getTestConfig();
  if (!testConfig) return null;

  const client = new EtoroClient(testConfig);
  const paths = createPathResolver(testConfig.environment);

  return { client, paths };
}

export function skipIfNoCredentials() {
  const testConfig = getTestConfig();
  if (!testConfig) {
    console.log("⏭ Skipping integration tests: ETORO_PUBLIC_KEY and ETORO_PRIVATE_KEY not set in .env");
    return true;
  }
  return false;
}

/** Parse the JSON payload of an MCP tool result, failing loudly on tool errors. */
export function toolJson<T = Record<string, unknown>>(result: unknown): T {
  const r = result as { isError?: boolean; content: Array<{ text: string }> };
  if (r.isError) throw new Error(r.content[0].text);
  const text = r.content[0].text;
  // Empty API responses serialize to undefined text
  return (text === undefined ? undefined : JSON.parse(text)) as T;
}
