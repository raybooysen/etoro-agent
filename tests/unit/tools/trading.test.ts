import { describe, it, expect, vi } from "vitest";
import {
  lookupInstrumentId,
  registerTradingTools,
  buildOrderRequest,
  buildUpdatePositionRequest,
  buildClosePositionBody,
} from "../../../src/tools/trading.js";
import { createMockServer, createMockClient, demoPaths, realPaths } from "../../helpers/mock-mcp.js";

describe("lookupInstrumentId", () => {
  it("finds instrumentID from { positions: [...] } (camelCase)", () => {
    const portfolio = {
      positions: [
        { positionID: 123, instrumentID: 18 },
        { positionID: 456, instrumentID: 42 },
      ],
    };
    expect(lookupInstrumentId(portfolio, 123)).toBe(18);
    expect(lookupInstrumentId(portfolio, 456)).toBe(42);
  });

  it("finds InstrumentID from { Positions: [...] } (PascalCase)", () => {
    const portfolio = {
      Positions: [
        { PositionID: 123, InstrumentID: 18 },
      ],
    };
    expect(lookupInstrumentId(portfolio, 123)).toBe(18);
  });

  it("works with a flat array of positions", () => {
    const portfolio = [
      { positionID: 123, instrumentID: 18 },
    ];
    expect(lookupInstrumentId(portfolio, 123)).toBe(18);
  });

  it("returns undefined when position not found", () => {
    const portfolio = {
      positions: [
        { positionID: 123, instrumentID: 18 },
      ],
    };
    expect(lookupInstrumentId(portfolio, 999)).toBeUndefined();
  });

  it("finds instrumentID from actual API shape { clientPortfolio: { positions: [...] } }", () => {
    const portfolio = {
      clientPortfolio: {
        positions: [
          { positionID: 3471852411, instrumentID: 18 },
          { positionID: 3471853059, instrumentID: 1001 },
          { positionID: 3471853067, instrumentID: 100000 },
        ],
        credit: 71103.83,
        unrealizedPnL: -769.85,
      },
    };
    expect(lookupInstrumentId(portfolio, 3471852411)).toBe(18);
    expect(lookupInstrumentId(portfolio, 3471853059)).toBe(1001);
    expect(lookupInstrumentId(portfolio, 3471853067)).toBe(100000);
  });

  it("finds InstrumentID from PascalCase { ClientPortfolio: { Positions: [...] } }", () => {
    const portfolio = {
      ClientPortfolio: {
        Positions: [
          { PositionID: 123, InstrumentID: 18 },
        ],
      },
    };
    expect(lookupInstrumentId(portfolio, 123)).toBe(18);
  });

  it("returns undefined for null/undefined/non-object input", () => {
    expect(lookupInstrumentId(null, 123)).toBeUndefined();
    expect(lookupInstrumentId(undefined, 123)).toBeUndefined();
    expect(lookupInstrumentId("string", 123)).toBeUndefined();
  });

  it("returns undefined when positions array has no instrumentID", () => {
    const portfolio = {
      positions: [
        { positionID: 123 },
      ],
    };
    expect(lookupInstrumentId(portfolio, 123)).toBeUndefined();
  });
});

describe("buildOrderRequest", () => {
  it("adds action 'open' and drops undefined fields", () => {
    const r = buildOrderRequest({ transaction: "buy", instrumentId: 1001, amount: 50, leverage: undefined });
    expect(r).toEqual({ ok: true, body: { action: "open", transaction: "buy", instrumentId: 1001, amount: 50 } });
  });

  it("returns a readable error for invalid input", () => {
    const r = buildOrderRequest({ transaction: "buy", amount: 50 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("exactly one of instrumentId or symbol");
  });

  it("builds a market-if-touched (pending) order", () => {
    const r = buildOrderRequest({ transaction: "buy", symbol: "AAPL", units: 1, orderType: "mit", triggerRate: 150 });
    expect(r).toEqual({
      ok: true,
      body: { action: "open", transaction: "buy", symbol: "AAPL", units: 1, orderType: "mit", triggerRate: 150 },
    });
  });
});

describe("buildUpdatePositionRequest", () => {
  it("builds an SL/TP update body", () => {
    expect(buildUpdatePositionRequest({ stopLossRate: 90, takeProfitRate: undefined })).toEqual({
      ok: true, body: { stopLossRate: 90 },
    });
  });

  it("rejects an empty update", () => {
    expect(buildUpdatePositionRequest({}).ok).toBe(false);
  });
});

describe("buildClosePositionBody", () => {
  it("uses InstrumentId (lowercase d) as required by the API", () => {
    expect(buildClosePositionBody(18)).toEqual({ InstrumentId: 18 });
  });

  it("includes UnitsToDeduct for a partial close", () => {
    expect(buildClosePositionBody(18, 0.5)).toEqual({ InstrumentId: 18, UnitsToDeduct: 0.5 });
  });
});

function setupTrading(paths = demoPaths) {
  const client = createMockClient({
    get: vi.fn().mockResolvedValue({}),
    post: vi.fn().mockResolvedValue({}),
    patch: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
  });
  const { tool, handlers } = createMockServer();
  registerTradingTools(tool as any, client, paths);
  return { client, handlers };
}

describe("open_order handler", () => {
  it("posts a v2 market order by amount to the demo orders endpoint", async () => {
    const { client, handlers } = setupTrading();
    await handlers.get("open_order")!({ transaction: "buy", instrumentId: 1, amount: 100 });
    expect(client.post).toHaveBeenCalledWith("/api/v2/trading/execution/demo/orders", {
      action: "open", transaction: "buy", instrumentId: 1, amount: 100,
    });
  });

  it("posts to the real orders endpoint when environment is real", async () => {
    const { client, handlers } = setupTrading(realPaths);
    await handlers.get("open_order")!({ transaction: "buy", symbol: "BTC", units: 0.01 });
    expect(client.post).toHaveBeenCalledWith("/api/v2/trading/execution/orders", {
      action: "open", transaction: "buy", symbol: "BTC", units: 0.01,
    });
  });

  it("passes leverage, SL/TP and trailing stop through", async () => {
    const { client, handlers } = setupTrading();
    await handlers.get("open_order")!({
      transaction: "sellShort", instrumentId: 1, units: 10, leverage: 2,
      stopLossRate: 120, takeProfitRate: 80, stopLossType: "trailing",
    });
    expect(client.post).toHaveBeenCalledWith(demoPaths.orders(), {
      action: "open", transaction: "sellShort", instrumentId: 1, units: 10, leverage: 2,
      stopLossRate: 120, takeProfitRate: 80, stopLossType: "trailing",
    });
  });

  it("rejects invalid orders without calling the API", async () => {
    const { client, handlers } = setupTrading();
    const result = await handlers.get("open_order")!({ transaction: "buy", instrumentId: 1 });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Invalid order: Provide exactly one of amount or units");
    expect(client.post).not.toHaveBeenCalled();
  });

  it("rejects leveraged orders without a stop loss", async () => {
    const { client, handlers } = setupTrading();
    const result = await handlers.get("open_order")!({ transaction: "buy", instrumentId: 1, amount: 100, leverage: 5 });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("stopLossRate is required");
    expect(client.post).not.toHaveBeenCalled();
  });

  it("returns errorContent when the client throws", async () => {
    const client = createMockClient({ post: vi.fn().mockRejectedValue(new Error("insufficient funds")) });
    const { tool, handlers } = createMockServer();
    registerTradingTools(tool as any, client, demoPaths);

    const result = await handlers.get("open_order")!({ transaction: "buy", instrumentId: 1, amount: 100 });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Failed to open order: insufficient funds");
  });
});

describe("close_position handler", () => {
  it("closes using an explicitly provided instrumentId", async () => {
    const { client, handlers } = setupTrading();
    await handlers.get("close_position")!({ positionId: 100, instrumentId: 18 });
    expect(client.get).not.toHaveBeenCalled();
    expect(client.post).toHaveBeenCalledWith(demoPaths.trading("market-close-orders/positions/100"), { InstrumentId: 18 });
  });

  it("auto-looks-up the instrument from the portfolio when not provided", async () => {
    const client = createMockClient({
      get: vi.fn().mockResolvedValue({ positions: [{ positionID: 100, instrumentID: 18 }] }),
      post: vi.fn().mockResolvedValue({}),
    });
    const { tool, handlers } = createMockServer();
    registerTradingTools(tool as any, client, demoPaths);

    await handlers.get("close_position")!({ positionId: 100 });

    expect(client.get).toHaveBeenCalledWith(demoPaths.portfolio());
    expect(client.post).toHaveBeenCalledWith(demoPaths.trading("market-close-orders/positions/100"), { InstrumentId: 18 });
  });

  it("errors when auto-lookup can't find the position", async () => {
    const client = createMockClient({ get: vi.fn().mockResolvedValue({ positions: [] }) });
    const { tool, handlers } = createMockServer();
    registerTradingTools(tool as any, client, demoPaths);

    const result = await handlers.get("close_position")!({ positionId: 100 });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Could not find position 100");
  });

  it("includes UnitsToDeduct for a partial close", async () => {
    const { client, handlers } = setupTrading();
    await handlers.get("close_position")!({ positionId: 100, instrumentId: 18, unitsToDeduct: 2 });
    expect(client.post).toHaveBeenCalledWith(demoPaths.trading("market-close-orders/positions/100"), {
      InstrumentId: 18, UnitsToDeduct: 2,
    });
  });

  it("returns errorContent when the client throws", async () => {
    const client = createMockClient({ post: vi.fn().mockRejectedValue(new Error("market closed")) });
    const { tool, handlers } = createMockServer();
    registerTradingTools(tool as any, client, demoPaths);

    const result = await handlers.get("close_position")!({ positionId: 100, instrumentId: 18 });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Failed to close position: market closed");
  });
});

describe("manage_order handler", () => {
  it("cancel_order deletes via the v2 orders endpoint", async () => {
    const { client, handlers } = setupTrading();
    await handlers.get("manage_order")!({ action: "cancel_order", orderId: 55 });
    expect(client.delete).toHaveBeenCalledWith("/api/v2/trading/execution/demo/orders/55");
  });

  it("rejects cancel_order without orderId", async () => {
    const { client, handlers } = setupTrading();
    const result = await handlers.get("manage_order")!({ action: "cancel_order" });
    expect(result.isError).toBe(true);
    expect(client.delete).not.toHaveBeenCalled();
  });

  it("cancel_close_order deletes via the v1 close-orders endpoint", async () => {
    const { client, handlers } = setupTrading();
    await handlers.get("manage_order")!({ action: "cancel_close_order", orderId: 77 });
    expect(client.delete).toHaveBeenCalledWith(demoPaths.trading("market-close-orders/77"));
  });

  it("rejects cancel_close_order without orderId", async () => {
    const { handlers } = setupTrading();
    const result = await handlers.get("manage_order")!({ action: "cancel_close_order" });
    expect(result.isError).toBe(true);
  });

  it("update_position patches SL/TP on the v2 positions endpoint", async () => {
    const { client, handlers } = setupTrading();
    await handlers.get("manage_order")!({
      action: "update_position", positionId: 9, stopLossRate: 90, clearTakeProfit: true,
    });
    expect(client.patch).toHaveBeenCalledWith("/api/v2/trading/demo/positions/9", {
      stopLossRate: 90, clearTakeProfit: true,
    });
  });

  it("update_position uses the real path when environment is real", async () => {
    const { client, handlers } = setupTrading(realPaths);
    await handlers.get("manage_order")!({ action: "update_position", positionId: 9, takeProfitRate: 200 });
    expect(client.patch).toHaveBeenCalledWith("/api/v2/trading/positions/9", { takeProfitRate: 200 });
  });

  it("rejects update_position without positionId", async () => {
    const { client, handlers } = setupTrading();
    const result = await handlers.get("manage_order")!({ action: "update_position", stopLossRate: 90 });
    expect(result.isError).toBe(true);
    expect(client.patch).not.toHaveBeenCalled();
  });

  it("rejects update_position with no SL/TP fields", async () => {
    const { client, handlers } = setupTrading();
    const result = await handlers.get("manage_order")!({ action: "update_position", positionId: 9 });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Invalid update");
    expect(client.patch).not.toHaveBeenCalled();
  });

  it("returns errorContent when the client throws", async () => {
    const client = createMockClient({ delete: vi.fn().mockRejectedValue(new Error("not found")) });
    const { tool, handlers } = createMockServer();
    registerTradingTools(tool as any, client, demoPaths);

    const result = await handlers.get("manage_order")!({ action: "cancel_order", orderId: 1 });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Failed to manage order: not found");
  });
});
