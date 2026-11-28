import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { loadConfig } from "../../src/config.js";

const KEY_VARS = ["ETORO_PUBLIC_KEY", "ETORO_PRIVATE_KEY", "ETORO_API_KEY", "ETORO_USER_KEY", "ETORO_ENVIRONMENT"];

describe("loadConfig", () => {
  let stderr: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.unstubAllEnvs();
    // Start from a clean slate regardless of the developer's shell / .env
    for (const name of KEY_VARS) vi.stubEnv(name, undefined as unknown as string);
    process.argv = ["node", "index.js"];
    stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    stderr.mockRestore();
    vi.unstubAllEnvs();
  });

  it("loads config from environment variables", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "env-public");
    vi.stubEnv("ETORO_PRIVATE_KEY", "env-private");
    vi.stubEnv("ETORO_ENVIRONMENT", "real");

    expect(loadConfig()).toEqual({
      publicKey: "env-public",
      privateKey: "env-private",
      environment: "real",
    });
    expect(stderr).not.toHaveBeenCalled();
  });

  it("defaults environment to demo when not specified", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "pub");
    vi.stubEnv("ETORO_PRIVATE_KEY", "priv");

    expect(loadConfig().environment).toBe("demo");
  });

  it("throws on missing ETORO_PUBLIC_KEY", () => {
    vi.stubEnv("ETORO_PRIVATE_KEY", "priv");
    expect(() => loadConfig()).toThrow("ETORO_PUBLIC_KEY is required");
  });

  it("throws on missing ETORO_PRIVATE_KEY", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "pub");
    expect(() => loadConfig()).toThrow("ETORO_PRIVATE_KEY is required");
  });

  it("falls back to deprecated ETORO_API_KEY / ETORO_USER_KEY with a warning", () => {
    vi.stubEnv("ETORO_API_KEY", "legacy-public");
    vi.stubEnv("ETORO_USER_KEY", "legacy-private");

    const config = loadConfig();

    expect(config.publicKey).toBe("legacy-public");
    expect(config.privateKey).toBe("legacy-private");
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("ETORO_API_KEY is deprecated"));
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("ETORO_USER_KEY is deprecated"));
  });

  it("prefers new env var names over deprecated ones", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "new-public");
    vi.stubEnv("ETORO_PRIVATE_KEY", "new-private");
    vi.stubEnv("ETORO_API_KEY", "legacy-public");
    vi.stubEnv("ETORO_USER_KEY", "legacy-private");

    const config = loadConfig();

    expect(config.publicKey).toBe("new-public");
    expect(config.privateKey).toBe("new-private");
    expect(stderr).not.toHaveBeenCalled();
  });

  it("CLI --public-key=value overrides env var", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "env-public");
    vi.stubEnv("ETORO_PRIVATE_KEY", "priv");
    process.argv = ["node", "index.js", "--public-key=cli-public"];

    expect(loadConfig().publicKey).toBe("cli-public");
  });

  it("CLI --public-key value (space-separated) overrides env var", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "env-public");
    vi.stubEnv("ETORO_PRIVATE_KEY", "priv");
    process.argv = ["node", "index.js", "--public-key", "cli-public"];

    expect(loadConfig().publicKey).toBe("cli-public");
  });

  it("CLI --private-key overrides env var", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "pub");
    vi.stubEnv("ETORO_PRIVATE_KEY", "env-private");
    process.argv = ["node", "index.js", "--private-key=cli-private"];

    expect(loadConfig().privateKey).toBe("cli-private");
  });

  it("deprecated CLI --api-key / --user-key still work and override env vars", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "env-public");
    vi.stubEnv("ETORO_PRIVATE_KEY", "env-private");
    process.argv = ["node", "index.js", "--api-key", "cli-public", "--user-key=cli-private"];

    const config = loadConfig();

    expect(config.publicKey).toBe("cli-public");
    expect(config.privateKey).toBe("cli-private");
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("--api-key is deprecated"));
  });

  it("CLI --environment overrides env var", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "pub");
    vi.stubEnv("ETORO_PRIVATE_KEY", "priv");
    vi.stubEnv("ETORO_ENVIRONMENT", "demo");
    process.argv = ["node", "index.js", "--environment", "real"];

    expect(loadConfig().environment).toBe("real");
  });

  it("all CLI args override all env vars", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "env-public");
    vi.stubEnv("ETORO_PRIVATE_KEY", "env-private");
    vi.stubEnv("ETORO_ENVIRONMENT", "demo");
    process.argv = [
      "node",
      "index.js",
      "--public-key=cli-public",
      "--private-key=cli-private",
      "--environment=real",
    ];

    expect(loadConfig()).toEqual({
      publicKey: "cli-public",
      privateKey: "cli-private",
      environment: "real",
    });
  });

  it("throws on invalid environment value", () => {
    vi.stubEnv("ETORO_PUBLIC_KEY", "pub");
    vi.stubEnv("ETORO_PRIVATE_KEY", "priv");
    vi.stubEnv("ETORO_ENVIRONMENT", "staging");

    expect(() => loadConfig()).toThrow("Invalid configuration");
  });
});
