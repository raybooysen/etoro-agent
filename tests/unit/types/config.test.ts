import { describe, it, expect } from "vitest";
import { ConfigSchema, EnvironmentSchema } from "../../../src/types/config.js";

describe("EnvironmentSchema", () => {
  it("accepts 'demo'", () => {
    expect(EnvironmentSchema.parse("demo")).toBe("demo");
  });

  it("accepts 'real'", () => {
    expect(EnvironmentSchema.parse("real")).toBe("real");
  });

  it("rejects invalid values", () => {
    expect(() => EnvironmentSchema.parse("staging")).toThrow();
  });
});

describe("ConfigSchema", () => {
  it("parses valid config", () => {
    const result = ConfigSchema.parse({
      publicKey: "key-123",
      privateKey: "user-456",
      environment: "real",
    });
    expect(result).toEqual({
      publicKey: "key-123",
      privateKey: "user-456",
      environment: "real",
    });
  });

  it("defaults environment to demo", () => {
    const result = ConfigSchema.parse({
      publicKey: "key",
      privateKey: "user",
    });
    expect(result.environment).toBe("demo");
  });

  it("rejects empty publicKey", () => {
    expect(() =>
      ConfigSchema.parse({ publicKey: "", privateKey: "user" }),
    ).toThrow("ETORO_PUBLIC_KEY is required");
  });

  it("rejects empty privateKey", () => {
    expect(() =>
      ConfigSchema.parse({ publicKey: "key", privateKey: "" }),
    ).toThrow("ETORO_PRIVATE_KEY is required");
  });

  it("rejects missing publicKey", () => {
    expect(() => ConfigSchema.parse({ privateKey: "user" })).toThrow();
  });
});
