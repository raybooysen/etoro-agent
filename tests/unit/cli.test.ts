import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EtoroClient } from "../../src/client.js";
import { parseArgs, orderInputFromFlags } from "../../src/cli.js";

describe("parseArgs", () => {
  it("splits positional args from flags", () => {
    const { positional, flags } = parseArgs(["market", "search", "AAPL", "--filter-by", "symbol"]);
    expect(positional).toEqual(["market", "search", "AAPL"]);
    expect(flags).toEqual({ "filter-by": "symbol" });
  });

  it("supports --flag=value syntax", () => {
    const { flags } = parseArgs(["identity", "--output=table"]);
    expect(flags).toEqual({ output: "table" });
  });

  it("treats a trailing flag with no value as boolean true", () => {
    const { flags } = parseArgs(["identity", "--verbose"]);
    expect(flags).toEqual({ verbose: "true" });
  });

  it("does not treat a global flag's value as positional", () => {
    const { positional, flags } = parseArgs(["--public-key", "abc123", "identity"]);
    expect(positional).toEqual(["identity"]);
    expect(flags).toEqual({ "public-key": "abc123" });
  });

  it("still treats deprecated --api-key's value as non-positional", () => {
    const { positional } = parseArgs(["--api-key", "abc123", "identity"]);
    expect(positional).toEqual(["identity"]);
  });
});

describe("orderInputFromFlags", () => {
  it("maps --buy and size/instrument flags", () => {
    expect(orderInputFromFlags({ buy: "true", instrument: "1001", amount: "50" })).toMatchObject({
      transaction: "buy", instrumentId: 1001, amount: 50,
    });
  });

  it("maps --sell to sellShort and --trailing to a trailing stop", () => {
    expect(orderInputFromFlags({ sell: "true", symbol: "tsla", units: "2", "stop-loss": "300", trailing: "true" }))
      .toMatchObject({ transaction: "sellShort", symbol: "TSLA", units: 2, stopLossRate: 300, stopLossType: "trailing" });
  });

  it("maps order type and rates", () => {
    expect(orderInputFromFlags({ buy: "true", "order-type": "limitIOC", "limit-rate": "99.5" }))
      .toMatchObject({ orderType: "limitIOC", limitRate: 99.5 });
  });
});

vi.mock("../../src/client.js", () => {
  // A `function` expression (not an arrow function) is required here: vitest's
  // mock functions reject `new` on a mock whose implementation is an arrow
  // function, since arrow functions have no [[Construct]] internal method.
  const EtoroClient = vi.fn().mockImplementation(function () {
    return {
      get: vi.fn().mockResolvedValue({ mocked: true }),
      post: vi.fn().mockResolvedValue({ mocked: true }),
      put: vi.fn().mockResolvedValue({ mocked: true }),
      patch: vi.fn().mockResolvedValue({ mocked: true }),
      delete: vi.fn().mockResolvedValue({ mocked: true }),
    };
  });
  return { EtoroClient };
});

describe("main() command dispatch", () => {
  const originalArgv = process.argv;
  const originalEnv = { ...process.env };
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    process.env.ETORO_PUBLIC_KEY = "test-key";
    process.env.ETORO_PRIVATE_KEY = "test-user";
    process.env.ETORO_ENVIRONMENT = "demo";
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    // Throw rather than no-op: src/cli.ts's error() helper relies on process.exit
    // actually halting execution (e.g. requireArg() falls through to use the
    // missing argument if exit doesn't stop the call stack), matching real
    // process.exit(1) behavior. Callers below swallow this sentinel.
    exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`process.exit(${code})`);
    }) as unknown as typeof process.exit);
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.argv = originalArgv;
    process.env = { ...originalEnv };
    logSpy.mockRestore();
    errorSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it("prints help with no command", async () => {
    process.argv = ["node", "cli.js"];
    const { main } = await import("../../src/cli.js");
    await main();
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("Usage: etoro-cli"));
  });

  it("dispatches the identity command", async () => {
    process.argv = ["node", "cli.js", "identity"];
    const { main } = await import("../../src/cli.js");
    await main();
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('"mocked": true'));
  });

  it("errors on an unknown market subcommand", async () => {
    process.argv = ["node", "cli.js", "market", "bogus"];
    const { main } = await import("../../src/cli.js");
    await main().catch(() => {});
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Unknown market subcommand: bogus"));
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("errors when a required positional argument is missing", async () => {
    process.argv = ["node", "cli.js", "market", "search"];
    const { main } = await import("../../src/cli.js");
    await main().catch(() => {});
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Missing required argument: <query>"));
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("renders table output when --output=table is passed", async () => {
    process.argv = ["node", "cli.js", "identity", "--output=table"];
    const { main } = await import("../../src/cli.js");
    await main();
    // { mocked: true } is a single object, not an array of objects, so formatTable
    // returns null and main() falls back to JSON — assert that fallback happened.
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('"mocked": true'));
  });

  /** The mocked client instance created by the most recent main() call. */
  function lastClient() {
    const results = vi.mocked(EtoroClient).mock.results;
    return results[results.length - 1].value as Record<"get" | "post" | "put" | "patch" | "delete", ReturnType<typeof vi.fn>>;
  }

  async function run(...args: string[]) {
    process.argv = ["node", "cli.js", ...args];
    const { main } = await import("../../src/cli.js");
    await main().catch(() => {});
    return lastClient();
  }

  it("trade open posts a v2 order", async () => {
    const client = await run("trade", "open", "--instrument", "1001", "--buy", "--amount", "50");
    expect(client.post).toHaveBeenCalledWith("/api/v2/trading/execution/demo/orders", {
      action: "open", transaction: "buy", instrumentId: 1001, amount: 50,
    });
  });

  it("trade open rejects an invalid order before calling the API", async () => {
    const client = await run("trade", "open", "--instrument", "1001", "--buy");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Invalid order"));
    expect(client.post).not.toHaveBeenCalled();
  });

  it("trade open requires --buy or --sell", async () => {
    await run("trade", "open", "--instrument", "1001", "--amount", "50");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Must specify --buy or --sell"));
  });

  it("trade limit places a market-if-touched order at --rate", async () => {
    const client = await run("trade", "limit", "--symbol", "AAPL", "--buy", "--amount", "100", "--rate", "150");
    expect(client.post).toHaveBeenCalledWith("/api/v2/trading/execution/demo/orders", {
      action: "open", transaction: "buy", symbol: "AAPL", amount: 100, orderType: "mit", triggerRate: 150,
    });
  });

  it("trade close sends InstrumentId and optional units", async () => {
    const client = await run("trade", "close", "123", "--instrument", "18", "--units", "2");
    expect(client.post).toHaveBeenCalledWith(
      "/api/v1/trading/execution/demo/market-close-orders/positions/123",
      { InstrumentId: 18, UnitsToDeduct: 2 },
    );
  });

  it("trade cancel deletes via the v2 orders endpoint", async () => {
    const client = await run("trade", "cancel", "555");
    expect(client.delete).toHaveBeenCalledWith("/api/v2/trading/execution/demo/orders/555");
  });

  it("trade cancel --type close cancels a pending close order", async () => {
    const client = await run("trade", "cancel", "555", "--type", "close");
    expect(client.delete).toHaveBeenCalledWith("/api/v1/trading/execution/demo/market-close-orders/555");
  });

  it("trade update patches SL/TP", async () => {
    const client = await run("trade", "update", "9", "--stop-loss", "90", "--clear-take-profit");
    expect(client.patch).toHaveBeenCalledWith("/api/v2/trading/demo/positions/9", {
      stopLossRate: 90, clearTakeProfit: true,
    });
  });

  it("portfolio order uses the v2 lookup endpoint", async () => {
    const client = await run("portfolio", "order", "42");
    expect(client.get).toHaveBeenCalledWith("/api/v2/trading/info/demo/orders:lookup", { orderId: "42" });
  });

  it("portfolio order --reference-id looks up by referenceId", async () => {
    const client = await run("portfolio", "order", "--reference-id", "abc");
    expect(client.get).toHaveBeenCalledWith("/api/v2/trading/info/demo/orders:lookup", { referenceId: "abc" });
  });

  it("watchlist rename uses ?newName=", async () => {
    const client = await run("watchlist", "rename", "w1", "Tech");
    expect(client.put).toHaveBeenCalledWith("/api/v1/watchlists/w1", undefined, { newName: "Tech" });
  });

  it("watchlist add-items sends watchlist item objects", async () => {
    const client = await run("watchlist", "add-items", "w1", "1001,1002");
    expect(client.post).toHaveBeenCalledWith("/api/v1/watchlists/w1/items", [
      { itemId: 1001, itemType: "Instrument" },
      { itemId: 1002, itemType: "Instrument" },
    ]);
  });

  it("agent-portfolio scopes lists token scopes", async () => {
    const client = await run("agent-portfolio", "scopes");
    expect(client.get).toHaveBeenCalledWith("/api/v2/agent-portfolios/user-tokens/scopes");
  });

  it("agent-portfolio create posts the v2 body", async () => {
    const client = await run(
      "agent-portfolio", "create", "--name", "Momentum", "--amount", "500",
      "--token-name", "bot", "--scopes", "etoro-public:demo:read,etoro-public:demo:write",
    );
    expect(client.post).toHaveBeenCalledWith("/api/v2/agent-portfolios", {
      agentPortfolioName: "Momentum",
      investmentAmountInUsd: 500,
      userTokenName: "bot",
      scopeNames: ["etoro-public:demo:read", "etoro-public:demo:write"],
    });
  });

  it("errors on an unknown agent-portfolio subcommand", async () => {
    await run("agent-portfolio", "bogus");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Unknown agent-portfolio subcommand: bogus"));
  });

  it("the removed feed command is reported as unknown", async () => {
    await run("feed", "instrument", "1");
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("Unknown command: feed"));
  });
});
