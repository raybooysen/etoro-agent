import { describe, it, expect } from "vitest";
import {
  createPathResolver,
  type Environment,
  type PathResolver,
} from "../../../src/utils/path-resolver.js";

describe("createPathResolver", () => {
  const demo = createPathResolver("demo");
  const real = createPathResolver("real");

  describe("trading", () => {
    it("returns demo execution path with /demo/ segment", () => {
      expect(demo.trading("open")).toBe(
        "/api/v1/trading/execution/demo/open"
      );
    });

    it("returns real execution path without /demo/ segment", () => {
      expect(real.trading("open")).toBe("/api/v1/trading/execution/open");
    });

    it("handles nested subpaths", () => {
      expect(demo.trading("limit/close")).toBe(
        "/api/v1/trading/execution/demo/limit/close"
      );
      expect(real.trading("limit/close")).toBe(
        "/api/v1/trading/execution/limit/close"
      );
    });
  });

  describe("portfolio (asymmetric)", () => {
    it("returns demo path with /demo/ segment", () => {
      expect(demo.portfolio()).toBe("/api/v1/trading/info/demo/portfolio");
    });

    it("returns real path WITHOUT /real/ segment", () => {
      expect(real.portfolio()).toBe("/api/v1/trading/info/portfolio");
    });
  });

  describe("pnl (asymmetric)", () => {
    it("returns demo path with /demo/ segment", () => {
      expect(demo.pnl()).toBe("/api/v1/trading/info/demo/pnl");
    });

    it("returns real path WITH /real/ segment", () => {
      expect(real.pnl()).toBe("/api/v1/trading/info/real/pnl");
    });
  });

  describe("orders (v2 unified orders)", () => {
    it("returns demo path with /demo/ segment", () => {
      expect(demo.orders()).toBe("/api/v2/trading/execution/demo/orders");
    });

    it("returns real path without /demo/ segment", () => {
      expect(real.orders()).toBe("/api/v2/trading/execution/orders");
    });

    it("appends the order ID for cancellation", () => {
      expect(demo.orders(99)).toBe("/api/v2/trading/execution/demo/orders/99");
      expect(real.orders("123")).toBe("/api/v2/trading/execution/orders/123");
    });
  });

  describe("orderLookup (v2)", () => {
    it("returns demo and real lookup paths", () => {
      expect(demo.orderLookup()).toBe("/api/v2/trading/info/demo/orders:lookup");
      expect(real.orderLookup()).toBe("/api/v2/trading/info/orders:lookup");
    });
  });

  describe("position (v2 SL/TP update)", () => {
    it("returns demo and real position paths", () => {
      expect(demo.position(42)).toBe("/api/v2/trading/demo/positions/42");
      expect(real.position("42")).toBe("/api/v2/trading/positions/42");
    });
  });

  describe("tradeHistory (asymmetric)", () => {
    it("returns demo path with /demo/ after /trade/", () => {
      expect(demo.tradeHistory()).toBe("/api/v1/trading/info/trade/demo/history");
    });

    it("returns real path without a segment", () => {
      expect(real.tradeHistory()).toBe("/api/v1/trading/info/trade/history");
    });
  });

  describe("marketData (no demo/real)", () => {
    it("returns market-data path", () => {
      expect(demo.marketData("search")).toBe("/api/v1/market-data/search");
      expect(real.marketData("instruments")).toBe(
        "/api/v1/market-data/instruments"
      );
    });
  });

  describe("social (no demo/real)", () => {
    it("returns user-info path", () => {
      expect(demo.social("people")).toBe("/api/v1/user-info/people");
      expect(real.social("people")).toBe("/api/v1/user-info/people");
    });
  });

  describe("watchlists", () => {
    it("returns base watchlists path without subpath", () => {
      expect(demo.watchlists()).toBe("/api/v1/watchlists");
    });

    it("returns watchlists path with subpath", () => {
      expect(demo.watchlists("123/items")).toBe(
        "/api/v1/watchlists/123/items"
      );
    });

    it("returns same path for demo and real", () => {
      expect(demo.watchlists()).toBe(real.watchlists());
    });
  });

  describe("identity", () => {
    it("returns /api/v1/me", () => {
      expect(demo.identity()).toBe("/api/v1/me");
      expect(real.identity()).toBe("/api/v1/me");
    });
  });

  describe("discovery", () => {
    it("returns base path with subpath appended", () => {
      expect(demo.discovery("curated-lists")).toBe(
        "/api/v1/curated-lists"
      );
      expect(real.discovery("market-recommendations")).toBe(
        "/api/v1/market-recommendations"
      );
    });
  });

  describe("piData", () => {
    it("returns pi-data path", () => {
      expect(demo.piData("stats")).toBe("/api/v1/pi-data/stats");
    });
  });

  describe("agentPortfolios", () => {
    it("returns base path without subpath", () => {
      expect(demo.agentPortfolios()).toBe("/api/v1/agent-portfolios");
    });

    it("returns path with subpath", () => {
      expect(real.agentPortfolios("123")).toBe(
        "/api/v1/agent-portfolios/123"
      );
    });
  });

  describe("agentPortfoliosV2", () => {
    it("returns v2 base path and subpaths", () => {
      expect(demo.agentPortfoliosV2()).toBe("/api/v2/agent-portfolios");
      expect(real.agentPortfoliosV2("user-tokens/scopes")).toBe("/api/v2/agent-portfolios/user-tokens/scopes");
    });
  });

  describe("environment type", () => {
    it("accepts 'demo' and 'real' as valid environments", () => {
      const envs: Environment[] = ["demo", "real"];
      envs.forEach((env) => {
        const resolver = createPathResolver(env);
        expect(resolver).toBeDefined();
      });
    });
  });
});
