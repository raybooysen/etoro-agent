import { describe, it, expect } from "vitest";
import {
  OrderInputSchema,
  UpdatePositionSchema,
  ClosePositionSchema,
  WatchlistItemSchema,
  CreateAgentPortfolioSchema,
  CreateUserTokenSchema,
  UpdateUserTokenSchema,
  formatIssues,
} from "../../../src/types/api.js";

describe("OrderInputSchema", () => {
  const base = { transaction: "buy" as const, instrumentId: 1001, amount: 100 };

  it("accepts a minimal market order by amount", () => {
    expect(OrderInputSchema.safeParse(base).success).toBe(true);
  });

  it("accepts an order by symbol and units", () => {
    expect(OrderInputSchema.safeParse({ transaction: "buy", symbol: "AAPL", units: 2 }).success).toBe(true);
  });

  it("rejects both instrumentId and symbol", () => {
    const r = OrderInputSchema.safeParse({ ...base, symbol: "AAPL" });
    expect(r.success).toBe(false);
    expect(formatIssues(r.error!)).toContain("exactly one of instrumentId or symbol");
  });

  it("rejects neither instrumentId nor symbol", () => {
    const r = OrderInputSchema.safeParse({ transaction: "buy", amount: 100 });
    expect(r.success).toBe(false);
  });

  it("rejects both amount and units", () => {
    const r = OrderInputSchema.safeParse({ ...base, units: 1 });
    expect(formatIssues(r.error!)).toContain("exactly one of amount or units");
  });

  it("rejects neither amount nor units", () => {
    const r = OrderInputSchema.safeParse({ transaction: "buy", instrumentId: 1 });
    expect(r.success).toBe(false);
  });

  it("requires triggerRate for mit and rejects it otherwise", () => {
    expect(OrderInputSchema.safeParse({ ...base, orderType: "mit" }).success).toBe(false);
    expect(OrderInputSchema.safeParse({ ...base, orderType: "mit", triggerRate: 150 }).success).toBe(true);
    expect(OrderInputSchema.safeParse({ ...base, triggerRate: 150 }).success).toBe(false);
  });

  it("requires limitRate for limitIOC and rejects it otherwise", () => {
    expect(OrderInputSchema.safeParse({ ...base, orderType: "limitIOC" }).success).toBe(false);
    expect(OrderInputSchema.safeParse({ ...base, orderType: "limitIOC", limitRate: 150 }).success).toBe(true);
    expect(OrderInputSchema.safeParse({ ...base, orderType: "mkt", limitRate: 150 }).success).toBe(false);
  });

  it("requires stopLossRate when leverage > 1", () => {
    const r = OrderInputSchema.safeParse({ ...base, leverage: 2 });
    expect(formatIssues(r.error!)).toContain("stopLossRate is required when leverage");
    expect(OrderInputSchema.safeParse({ ...base, leverage: 2, stopLossRate: 90 }).success).toBe(true);
  });

  it("requires stopLossRate for sellShort", () => {
    const r = OrderInputSchema.safeParse({ ...base, transaction: "sellShort" });
    expect(formatIssues(r.error!)).toContain("sellShort");
  });

  it("requires stopLossRate for trailing stops", () => {
    expect(OrderInputSchema.safeParse({ ...base, stopLossType: "trailing" }).success).toBe(false);
    expect(OrderInputSchema.safeParse({ ...base, stopLossType: "trailing", stopLossRate: 90 }).success).toBe(true);
  });

  it("rejects unknown transaction values", () => {
    expect(OrderInputSchema.safeParse({ ...base, transaction: "sell" }).success).toBe(false);
  });
});

describe("UpdatePositionSchema", () => {
  it("accepts a stop loss update", () => {
    expect(UpdatePositionSchema.safeParse({ stopLossRate: 90 }).success).toBe(true);
  });

  it("accepts clearing take profit", () => {
    expect(UpdatePositionSchema.safeParse({ clearTakeProfit: true }).success).toBe(true);
  });

  it("rejects an empty update", () => {
    const r = UpdatePositionSchema.safeParse({});
    expect(formatIssues(r.error!)).toContain("at least one");
  });

  it("rejects setting and clearing stop loss together", () => {
    expect(UpdatePositionSchema.safeParse({ stopLossRate: 90, clearStopLoss: true }).success).toBe(false);
  });

  it("rejects setting and clearing take profit together", () => {
    expect(UpdatePositionSchema.safeParse({ takeProfitRate: 90, clearTakeProfit: true }).success).toBe(false);
  });
});

describe("ClosePositionSchema", () => {
  it("requires InstrumentId", () => {
    expect(ClosePositionSchema.safeParse({}).success).toBe(false);
    expect(ClosePositionSchema.safeParse({ InstrumentId: 18 }).success).toBe(true);
  });

  it("accepts UnitsToDeduct for partial close", () => {
    expect(ClosePositionSchema.safeParse({ InstrumentId: 18, UnitsToDeduct: 0.5 }).success).toBe(true);
  });
});

describe("WatchlistItemSchema", () => {
  it("accepts an instrument item", () => {
    expect(WatchlistItemSchema.safeParse({ itemId: 1001, itemType: "Instrument" }).success).toBe(true);
  });

  it("requires itemType", () => {
    expect(WatchlistItemSchema.safeParse({ itemId: 1001 }).success).toBe(false);
  });
});

describe("CreateAgentPortfolioSchema", () => {
  const valid = {
    investmentAmountInUsd: 1000,
    agentPortfolioName: "MyAgent1",
    userTokenName: "bot",
    scopeNames: ["etoro-public:demo:read"],
  };

  it("accepts a valid request", () => {
    expect(CreateAgentPortfolioSchema.safeParse(valid).success).toBe(true);
  });

  it("enforces the 6-10 character name length", () => {
    expect(CreateAgentPortfolioSchema.safeParse({ ...valid, agentPortfolioName: "abc" }).success).toBe(false);
    expect(CreateAgentPortfolioSchema.safeParse({ ...valid, agentPortfolioName: "abcdefghijk" }).success).toBe(false);
  });

  it("requires at least one scope", () => {
    expect(CreateAgentPortfolioSchema.safeParse({ ...valid, scopeNames: [] }).success).toBe(false);
  });
});

describe("CreateUserTokenSchema", () => {
  it("requires userTokenName and scopeNames", () => {
    expect(CreateUserTokenSchema.safeParse({ userTokenName: "t" }).success).toBe(false);
    expect(CreateUserTokenSchema.safeParse({ userTokenName: "t", scopeNames: ["s"] }).success).toBe(true);
  });
});

describe("UpdateUserTokenSchema", () => {
  it("rejects an empty update", () => {
    expect(UpdateUserTokenSchema.safeParse({}).success).toBe(false);
  });

  it("accepts a scope update", () => {
    expect(UpdateUserTokenSchema.safeParse({ scopeNames: ["s"] }).success).toBe(true);
  });
});

describe("formatIssues", () => {
  it("prefixes field-level issues with their path", () => {
    const r = ClosePositionSchema.safeParse({ InstrumentId: "x" });
    expect(formatIssues(r.error!)).toMatch(/^InstrumentId: /);
  });
});
