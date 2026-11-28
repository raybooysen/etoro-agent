import { describe, it, expect } from "vitest";
import { createTestClient, skipIfNoCredentials, toolJson } from "./setup.js";
import { createMockServer } from "../helpers/mock-mcp.js";
import { registerWatchlistTools } from "../../src/tools/watchlists.js";

const skip = skipIfNoCredentials();
const ctx = skip ? null : createTestClient()!;

type Json = Record<string, unknown>;

function watchlistTool() {
  const { tool, handlers } = createMockServer();
  registerWatchlistTools(tool as any, ctx!.client, ctx!.paths);
  return handlers.get("manage_watchlists")!;
}

/** Find a watchlist ID by name in the list response (field names vary). */
function findWatchlistId(list: unknown, name: string): string | undefined {
  const obj = list as Json;
  const lists = (obj.watchlists ?? obj.Watchlists ?? list) as Array<Json>;
  if (!Array.isArray(lists)) return undefined;
  const match = lists.find((w) => (w.name ?? w.Name) === name);
  const id = match?.watchlistId ?? match?.WatchlistId ?? match?.id;
  return id !== undefined ? String(id) : undefined;
}

describe.skipIf(skip)("Integration: Watchlists", () => {
  const run = skip ? null! : watchlistTool();
  const name = `it-${Date.now().toString().slice(-8)}`;
  const renamed = `${name}-r`;
  let watchlistId: string | undefined;

  it("lists watchlists", async () => {
    expect(toolJson(await run({ action: "list" }))).toBeDefined();
  });

  it("creates a watchlist (name as query param)", async () => {
    const created = toolJson<Json>(await run({ action: "create", name }));
    watchlistId = (created?.watchlistId ?? created?.WatchlistId ?? created?.id) as string | undefined;
    if (!watchlistId) watchlistId = findWatchlistId(toolJson(await run({ action: "list" })), name);
    expect(watchlistId).toBeDefined();
  });

  it("adds and removes items ([{ itemId, itemType }])", async () => {
    expect(watchlistId).toBeDefined();
    const added = await run({ action: "add_items", watchlistId, instrumentIds: "1001" });
    expect((added as { isError?: boolean }).isError).toBeFalsy();
    const after = toolJson<Json>(await run({ action: "get", watchlistId }));
    expect(JSON.stringify(after)).toContain("1001");
    const removed = await run({ action: "remove_items", watchlistId, instrumentIds: "1001" });
    expect((removed as { isError?: boolean }).isError).toBeFalsy();
  });

  it("renames the watchlist (?newName=)", async () => {
    expect(watchlistId).toBeDefined();
    const result = await run({ action: "rename", watchlistId, name: renamed });
    expect((result as { isError?: boolean }).isError).toBeFalsy();
  });

  it("re-ranks the watchlist (/rank/{id}?newRank=)", async () => {
    expect(watchlistId).toBeDefined();
    const result = await run({ action: "rank", watchlistId, rank: 1 });
    expect((result as { isError?: boolean }).isError).toBeFalsy();
  });

  it("deletes the watchlist", async () => {
    expect(watchlistId).toBeDefined();
    const result = await run({ action: "delete", watchlistId });
    expect((result as { isError?: boolean }).isError).toBeFalsy();
  });
});
