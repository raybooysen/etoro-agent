import { describe, it, expect } from "vitest";
import { createTestClient, skipIfNoCredentials, toolJson } from "./setup.js";
import { createMockServer } from "../helpers/mock-mcp.js";
import { registerAgentPortfolioTools } from "../../src/tools/agent-portfolios.js";

const skip = skipIfNoCredentials();
const ctx = skip ? null : createTestClient()!;

// Read-only: creating an agent portfolio deducts real (demo) balance, so it is not exercised here.
describe.skipIf(skip)("Integration: Agent Portfolios (read-only)", () => {
  function run(args: Record<string, unknown>) {
    const { tool, handlers } = createMockServer();
    registerAgentPortfolioTools(tool as any, ctx!.client, ctx!.paths);
    return handlers.get("manage_agent_portfolios")!(args);
  }

  it("lists agent portfolios (v1)", async () => {
    const result = (await run({ action: "list" })) as { isError?: boolean; content: Array<{ text: string }> };
    // Accounts without the agent-portfolio feature get a 403 — the endpoint itself is reachable
    if (result.isError && result.content[0].text.includes("HTTP 403")) {
      console.log("⏭ Agent portfolio feature not enabled for this account (403)");
      return;
    }
    expect(toolJson(result)).toBeDefined();
  });

  it("lists available token scopes (v2)", async () => {
    const scopes = toolJson(await run({ action: "list_scopes" }));
    expect(JSON.stringify(scopes)).toContain("etoro-public:");
  });
});
