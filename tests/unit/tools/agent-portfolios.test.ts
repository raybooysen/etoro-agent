// tests/unit/tools/agent-portfolios.test.ts
import { describe, it, expect, vi } from "vitest";
import { registerAgentPortfolioTools } from "../../../src/tools/agent-portfolios.js";
import { createMockServer, createMockClient, demoPaths } from "../../helpers/mock-mcp.js";

function setup() {
  const client = createMockClient({
    get: vi.fn().mockResolvedValue({}),
    post: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
    patch: vi.fn().mockResolvedValue({}),
  });
  const { tool, handlers } = createMockServer();
  registerAgentPortfolioTools(tool as any, client, demoPaths);
  return { client, handler: handlers.get("manage_agent_portfolios")! };
}

const createArgs = {
  action: "create",
  agentPortfolioName: "Momentum",
  agentPortfolioDescription: "trend follower",
  investmentAmountInUsd: 1000,
  userTokenName: "bot-token",
  scopeNames: ["etoro-public:demo:read", "etoro-public:demo:write"],
};

describe("manage_agent_portfolios handler", () => {
  it("list uses the v1 endpoint", async () => {
    const { client, handler } = setup();
    await handler({ action: "list" });
    expect(client.get).toHaveBeenCalledWith("/api/v1/agent-portfolios");
  });

  it("list_scopes uses the v2 scopes endpoint", async () => {
    const { client, handler } = setup();
    await handler({ action: "list_scopes" });
    expect(client.get).toHaveBeenCalledWith("/api/v2/agent-portfolios/user-tokens/scopes");
  });

  it("create posts the v2 body", async () => {
    const { client, handler } = setup();
    await handler(createArgs);
    expect(client.post).toHaveBeenCalledWith("/api/v2/agent-portfolios", {
      agentPortfolioName: "Momentum",
      agentPortfolioDescription: "trend follower",
      investmentAmountInUsd: 1000,
      userTokenName: "bot-token",
      scopeNames: ["etoro-public:demo:read", "etoro-public:demo:write"],
    });
  });

  it("rejects create with missing required fields", async () => {
    const { client, handler } = setup();
    const result = await handler({ action: "create", agentPortfolioName: "Momentum" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Invalid create request");
    expect(client.post).not.toHaveBeenCalled();
  });

  it("rejects create with a name outside 6-10 characters", async () => {
    const { client, handler } = setup();
    const result = await handler({ ...createArgs, agentPortfolioName: "Bot" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("agentPortfolioName");
    expect(client.post).not.toHaveBeenCalled();
  });

  it("delete uses the v1 endpoint", async () => {
    const { client, handler } = setup();
    await handler({ action: "delete", agentPortfolioId: "pf-1" });
    expect(client.delete).toHaveBeenCalledWith("/api/v1/agent-portfolios/pf-1");
  });

  it("rejects delete without agentPortfolioId", async () => {
    const { handler } = setup();
    const result = await handler({ action: "delete" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("agentPortfolioId is required");
  });

  it("create_token posts the v2 token body", async () => {
    const { client, handler } = setup();
    await handler({
      action: "create_token", agentPortfolioId: "pf-1",
      userTokenName: "t2", scopeNames: ["etoro-public:demo:read"], expiresAt: "2027-01-01T00:00:00Z",
    });
    expect(client.post).toHaveBeenCalledWith("/api/v2/agent-portfolios/pf-1/user-tokens", {
      userTokenName: "t2", scopeNames: ["etoro-public:demo:read"], expiresAt: "2027-01-01T00:00:00Z",
    });
  });

  it("rejects create_token without agentPortfolioId", async () => {
    const { client, handler } = setup();
    const result = await handler({ action: "create_token", userTokenName: "t", scopeNames: ["s"] });
    expect(result.isError).toBe(true);
    expect(client.post).not.toHaveBeenCalled();
  });

  it("rejects create_token without scopes", async () => {
    const { client, handler } = setup();
    const result = await handler({ action: "create_token", agentPortfolioId: "pf-1", userTokenName: "t" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Invalid token request");
    expect(client.post).not.toHaveBeenCalled();
  });

  it("revoke_token uses the v1 endpoint", async () => {
    const { client, handler } = setup();
    await handler({ action: "revoke_token", agentPortfolioId: "pf-1", userTokenId: "tok-1" });
    expect(client.delete).toHaveBeenCalledWith("/api/v1/agent-portfolios/pf-1/user-tokens/tok-1");
  });

  it("rejects revoke_token missing ids", async () => {
    const { handler } = setup();
    const result = await handler({ action: "revoke_token", agentPortfolioId: "pf-1" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("agentPortfolioId and userTokenId are required");
  });

  it("update_token patches the v2 endpoint", async () => {
    const { client, handler } = setup();
    await handler({
      action: "update_token", agentPortfolioId: "pf-1", userTokenId: "tok-1",
      ipsWhitelist: ["1.2.3.4"],
    });
    expect(client.patch).toHaveBeenCalledWith("/api/v2/agent-portfolios/pf-1/user-tokens/tok-1", {
      ipsWhitelist: ["1.2.3.4"],
    });
  });

  it("rejects update_token with nothing to update", async () => {
    const { client, handler } = setup();
    const result = await handler({ action: "update_token", agentPortfolioId: "pf-1", userTokenId: "tok-1" });
    expect(result.isError).toBe(true);
    expect(client.patch).not.toHaveBeenCalled();
  });

  it("rejects update_token missing ids", async () => {
    const { handler } = setup();
    const result = await handler({ action: "update_token", agentPortfolioId: "pf-1" });
    expect(result.isError).toBe(true);
  });

  it("returns errorContent when the client throws", async () => {
    const client = createMockClient({ get: vi.fn().mockRejectedValue(new Error("forbidden")) });
    const { tool, handlers } = createMockServer();
    registerAgentPortfolioTools(tool as any, client, demoPaths);

    const result = await handlers.get("manage_agent_portfolios")!({ action: "list" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Failed to manage agent portfolio: forbidden");
  });
});
