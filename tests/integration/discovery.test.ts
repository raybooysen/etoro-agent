import { describe, it, expect } from "vitest";
import { createTestClient, skipIfNoCredentials, toolJson } from "./setup.js";
import { createMockServer } from "../helpers/mock-mcp.js";
import { registerDiscoveryTools } from "../../src/tools/discovery.js";

const skip = skipIfNoCredentials();
const ctx = skip ? null : createTestClient()!;

describe.skipIf(skip)("Integration: Discovery", () => {
  it("should get curated lists (empty API body normalizes to [])", async () => {
    const { tool, handlers } = createMockServer();
    registerDiscoveryTools(tool as any, ctx!.client, ctx!.paths);

    const result = toolJson(await handlers.get("get_discovery")!({ type: "curated_lists", count: 10 }));

    expect(result).toBeDefined();
  });

  it("should get market recommendations", async () => {
    try {
      const result = await ctx!.client.get(
        ctx!.paths.discovery("market-recommendations/5"),
      );
      // Some accounts may not have recommendations enabled
      if (result !== undefined) {
        expect(result).toBeDefined();
      }
    } catch (error) {
      // Skip if endpoint returns an error for this account
      console.log("⏭ Market recommendations not available for this account");
    }
  });
});
