import { describe, it, expect, afterAll } from "vitest";
import { createTestClient, skipIfNoCredentials, getTestConfig, toolJson } from "./setup.js";
import { createMockServer } from "../helpers/mock-mcp.js";
import { registerTradingTools } from "../../src/tools/trading.js";
import { registerPortfolioTools } from "../../src/tools/portfolio.js";

const skip = skipIfNoCredentials();
const testConfig = skip ? null : getTestConfig()!;
const ctx = skip ? null : createTestClient()!;

// Only run trading tests on demo accounts
const skipTrading = skip || testConfig?.environment !== "demo";

// Crypto trades 24/7, so the flow works on weekends too
const SYMBOL = "BTC";

type Json = Record<string, unknown>;

function handlers() {
  const { tool, handlers } = createMockServer();
  registerTradingTools(tool as any, ctx!.client, ctx!.paths);
  registerPortfolioTools(tool as any, ctx!.client, ctx!.paths);
  return handlers;
}

const FINAL_STATUSES = new Set([3, 4, 5, 7, 9, 10]); // Filled, Rejected, PartiallyFilled, Canceled, CanceledPartiallyFilled, RejectedPartiallyFilled

const PENDING_STATUSES = new Set([11, 12]); // WaitingForMarket, PendingTriggeredRate

/** Poll the v2 order lookup until the order status is in `statuses` (or the timeout elapses). */
async function waitForOrder(
  h: ReturnType<typeof handlers>,
  orderId: number,
  statuses = FINAL_STATUSES,
  timeoutMs = 20_000,
): Promise<Json> {
  const deadline = Date.now() + timeoutMs;
  let info: Json = {};
  while (Date.now() < deadline) {
    try {
      info = toolJson<Json>(await h.get("get_portfolio")!({ view: "order", orderId }));
    } catch (error) {
      // A freshly placed order can briefly report "Order category ... not found" until it is indexed
      if (!(error instanceof Error && error.message.includes("not found"))) throw error;
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    const status = info.status as { id?: number } | undefined;
    if (status?.id !== undefined && statuses.has(status.id)) return info;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return info;
}

describe.skipIf(skipTrading)("Integration: Trading (Demo, v2 orders)", () => {
  const h = skipTrading ? null! : handlers();
  let orderId: number | undefined;
  let positionId: number | undefined;
  let instrumentId: number | undefined;
  let pendingOrderId: number | undefined;
  let positionClosed = false;

  // Safety net: never leave a pending order or open test position behind on the demo account
  afterAll(async () => {
    if (pendingOrderId !== undefined) {
      await h.get("manage_order")!({ action: "cancel_order", orderId: pendingOrderId });
    }
    if (positionId !== undefined && !positionClosed) {
      await h.get("close_position")!({ positionId, instrumentId });
    }
  });

  it("opens a market order by amount via open_order", async () => {
    const result = toolJson<Json>(await h.get("open_order")!({ transaction: "buy", symbol: SYMBOL, amount: 50 }));

    expect(result.orderId).toBeDefined();
    expect(result.referenceId).toBeDefined();
    orderId = Number(result.orderId);
  });

  it("looks up the order and finds the resulting position", async () => {
    expect(orderId).toBeDefined();
    const info = await waitForOrder(h, orderId!);
    const status = info.status as { id: number; name?: string; errorMessage?: string };

    expect([3, 5]).toContain(status.id); // Filled / PartiallyFilled
    const executions = info.positionExecutions as Array<{ positionId: number }>;
    expect(executions.length).toBeGreaterThan(0);
    positionId = executions[0].positionId;
    instrumentId = (info.asset as { instrumentId: number }).instrumentId;
  }, 30_000);

  it("updates take profit on the open position via manage_order update_position", async () => {
    expect(positionId).toBeDefined();
    const result = await h.get("manage_order")!({
      action: "update_position", positionId, takeProfitRate: 10_000_000,
    });
    expect((result as { isError?: boolean }).isError).toBeFalsy();
  });

  it("closes the position via close_position", async () => {
    expect(positionId).toBeDefined();
    const result = toolJson<Json>(await h.get("close_position")!({ positionId, instrumentId }));
    expect(result).toBeDefined();
    positionClosed = true;
  });

  it("places a far-away market-if-touched order and cancels it", async () => {
    // Trigger at 1/2 of the current price so it stays pending
    const rates = await ctx!.client.get<{ rates: Array<{ ask: number }> }>(
      ctx!.paths.marketData("instruments/rates"),
      { instrumentIds: String(instrumentId) },
    );
    const triggerRate = Math.round(rates.rates[0].ask / 2);

    const placed = toolJson<Json>(await h.get("open_order")!({
      transaction: "buy", instrumentId, amount: 50, orderType: "mit", triggerRate,
    }));
    expect(placed.orderId).toBeDefined();
    pendingOrderId = Number(placed.orderId);

    // An order can only be cancelled once it is pending (not while still Received/Placed)
    const pending = await waitForOrder(h, pendingOrderId, PENDING_STATUSES);
    expect(PENDING_STATUSES.has((pending.status as { id: number }).id)).toBe(true);

    const cancelled = await h.get("manage_order")!({ action: "cancel_order", orderId: pendingOrderId });
    expect((cancelled as { isError?: boolean }).isError).toBeFalsy();

    // Cancellation is asynchronous: 7 Canceled / 9 CanceledPartiallyFilled
    const final = await waitForOrder(h, pendingOrderId, new Set([7, 9]));
    expect([7, 9]).toContain((final.status as { id: number }).id);
    pendingOrderId = undefined;
  }, 60_000);
});
