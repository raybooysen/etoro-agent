import { EtoroClient } from "./client.js";
import { loadConfig, CONFIG_FLAGS } from "./config.js";
import { createPathResolver } from "./utils/path-resolver.js";
import { flattenCandles, fetchInstrumentsBatch, enrichWithNames } from "./tools/market-data.js";
import { TtlCache } from "./utils/cache.js";
import { flattenPnl, flattenPositions, extractTradeHistoryItems, extractPositionIds, orderLookupParams } from "./tools/portfolio.js";
import {
  lookupInstrumentId,
  buildOrderRequest,
  buildUpdatePositionRequest,
  buildClosePositionBody,
} from "./tools/trading.js";
import { toWatchlistItems } from "./tools/watchlists.js";
import { runAgentPortfolioAction, type AgentPortfolioAction } from "./tools/agent-portfolios.js";
import { formatTable } from "./utils/table-formatter.js";

// --- Arg parsing ---

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  const globalFlags = new Set<string>(CONFIG_FLAGS);

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        flags[arg.slice(2)] = argv[i + 1];
        // Skip next arg unless it's a global flag (handled by config.ts)
        if (!globalFlags.has(arg)) {
          i++;
        }
      } else {
        // Boolean flag
        flags[arg.slice(2)] = "true";
      }
    } else if (!globalFlags.has(argv[i - 1])) {
      positional.push(arg);
    }
    i++;
  }

  return { positional, flags };
}

function flag(flags: Record<string, string>, name: string): string | undefined {
  return flags[name];
}

function flagNum(flags: Record<string, string>, name: string): number | undefined {
  const v = flags[name];
  return v !== undefined ? Number(v) : undefined;
}

function flagList(flags: Record<string, string>, name: string): string[] | undefined {
  const v = flags[name];
  return v !== undefined ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
}

/** Map CLI trade flags onto the v2 order input (validated by buildOrderRequest). */
export function orderInputFromFlags(flags: Record<string, string>): Record<string, unknown> {
  const transaction = flags["buy"] === "true" ? "buy" : flags["sell"] === "true" ? "sellShort" : undefined;
  return {
    transaction,
    instrumentId: flagNum(flags, "instrument"),
    symbol: flag(flags, "symbol")?.toUpperCase(),
    amount: flagNum(flags, "amount"),
    units: flagNum(flags, "units"),
    leverage: flagNum(flags, "leverage"),
    orderType: flag(flags, "order-type"),
    triggerRate: flagNum(flags, "trigger-rate"),
    limitRate: flagNum(flags, "limit-rate"),
    stopLossRate: flagNum(flags, "stop-loss"),
    takeProfitRate: flagNum(flags, "take-profit"),
    stopLossType: flags["trailing"] === "true" ? "trailing" : undefined,
    settlementType: flag(flags, "settlement-type"),
  };
}

function requireArg(args: string[], index: number, name: string): string {
  if (!args[index]) {
    error(`Missing required argument: <${name}>`);
  }
  return args[index];
}

// --- Output ---

let outputFormat: "json" | "table" = "json";

function output(data: unknown): void {
  if (outputFormat === "table") {
    const table = formatTable(data);
    if (table) {
      console.log(table);
      return;
    }
  }
  console.log(JSON.stringify(data, null, 2));
}

function error(message: string): never {
  console.error(JSON.stringify({ error: message }));
  process.exit(1);
}

// --- Help ---

const HELP = `Usage: etoro-cli <command> [subcommand] [args] [options]

Global options:
  --public-key <key>       eToro public key (or ETORO_PUBLIC_KEY env var)
  --private-key <key>      eToro private key (or ETORO_PRIVATE_KEY env var)
  --environment <env>      demo or real (default: demo)
  --verbose                Show rate limit status on each request
  --output <format>        Output format: json (default) or table

Commands:
  identity                           Get authenticated user info

  market search <query>              Search instruments (auto-falls back to name if symbol not found)
  market instrument <ids>            Get instrument metadata (comma-separated IDs)
  market rates <ids>                 Get current rates (comma-separated IDs)
  market candles <id>                Get OHLC candles
    --interval <interval>              OneMinute|FiveMinutes|FifteenMinutes|ThirtyMinutes|
                                       OneHour|FourHours|OneDay|OneWeek (default: OneDay)
    --count <n>                        Number of candles, max 1000 (default: 100)
    --direction <dir>                  asc or desc (default: desc)
  market ref <type>                  Reference data: instrument-types|exchanges|stocks-industries
  market status <symbols>            Check if instruments are tradeable (comma-separated symbols)

  portfolio positions                Current portfolio positions
  portfolio pnl                      Portfolio P&L summary
  portfolio order <orderId>          Order status and resulting positions
    --reference-id <id>                Look up by referenceId instead of orderId
  portfolio history                  Trade history
    --min-date <YYYY-MM-DD>            Required: earliest date
    --include-names                    Include instrument names (opt-in)

  trade open                         Place an order to open a position
    --instrument <id> | --symbol <s>   Instrument (exactly one required)
    --buy | --sell                     Direction (required; --sell opens a short)
    --amount <n> | --units <n>         Size (exactly one required)
    --leverage <n>                     Leverage (default 1; >1 requires --stop-loss)
    --order-type <type>                mkt (default) | mit | limitIOC
    --trigger-rate <n>                 Trigger price (required for mit)
    --limit-rate <n>                   Limit price (required for limitIOC)
    --stop-loss <n>                    Stop loss rate (required for leverage>1 or --sell)
    --take-profit <n>                  Take profit rate
    --trailing                         Use a trailing stop loss
    --settlement-type <type>           cfd|real|realFutures|marginTrade (optional)
  trade open-units                   Alias for 'trade open' (use with --units)
  trade limit                        Pending order at a price (alias for --order-type mit)
    --rate <n>                         Trigger price (required)
  trade close <positionId>           Close a position
    --instrument <id>                  Instrument ID (looked up if omitted)
    --units <n>                        Partial close: units to close
  trade cancel <orderId>             Cancel a pending open order
    --type close                       Cancel a pending close order instead
  trade update <positionId>          Update stop loss / take profit on an open position
    --stop-loss <n>                    New stop loss rate
    --take-profit <n>                  New take profit rate
    --trailing                         Switch to a trailing stop loss
    --clear-stop-loss                  Remove the stop loss
    --clear-take-profit                Remove the take profit

  social search                      Search/discover traders
    --period <period>                  Required: CurrMonth|CurrYear|LastYear|etc.
    --popular-investor                 Filter: Popular Investors only
    --page <n>                         Page number
    --page-size <n>                    Results per page
  social user <username> <view>      User info: portfolio|gain|tradeinfo|daily-gain
  social copiers                     Get copiers info

  watchlist list                     List all watchlists
  watchlist get <id>                 Get a specific watchlist
  watchlist create <name>            Create a watchlist
  watchlist delete <id>              Delete a watchlist
  watchlist add-items <id> <ids>     Add instruments (comma-separated IDs)
  watchlist remove-items <id> <ids>  Remove instruments (comma-separated IDs)
  watchlist rename <id> <name>       Rename a watchlist
  watchlist rank <id> <rank>         Reorder a watchlist (set position)

  discovery curated                  Curated investment lists
  discovery recommendations          Personalized recommendations
    --count <n>                        Number of items (default: 10)

  agent-portfolio list               List agent portfolios
  agent-portfolio scopes             List scope names available for user tokens
  agent-portfolio create             Create an agent portfolio (deducts --amount from your balance)
    --name <name>                      Portfolio name, 6-10 chars (required)
    --amount <usd>                     Investment amount in USD (required)
    --token-name <name>                User token name (required)
    --scopes <a,b>                     Comma-separated scope names (required)
    --description <text>               Description (optional)
    --ips <ip,ip>                      IPv4 allow-list (optional)
    --expires-at <iso>                 Token expiry (optional)
  agent-portfolio delete <id>        Delete an agent portfolio
  agent-portfolio create-token <id>  Create a user token (--token-name, --scopes, --ips, --expires-at)
  agent-portfolio revoke-token <id> <tokenId>   Revoke a user token
  agent-portfolio update-token <id> <tokenId>   Update a token (--scopes, --ips, --expires-at)

  rate-limit                         Show current rate limit status

  help                               Show this help message
`;

// --- Main ---

export async function main(): Promise<void> {
  const { positional, flags: f } = parseArgs(process.argv.slice(2));
  const [command, sub, ...rest] = positional;

  if (!command || command === "help") {
    console.log(HELP);
    return;
  }

  const config = loadConfig();
  const verbose = f["verbose"] === "true";
  const fmt = flag(f, "output");
  if (fmt === "table") outputFormat = "table";
  const client = new EtoroClient(config, { verbose });
  const paths = createPathResolver(config.environment);

  switch (command) {
    case "identity":
      return output(await client.get(paths.identity()));

    case "market":
      switch (sub) {
        case "search": {
          const searchQuery = requireArg(rest, 0, "query");
          const filterBy = flag(f, "filter-by") ?? "symbol";
          const searchPage = flagNum(f, "page") ?? 1;
          const searchPageSize = flagNum(f, "page-size") ?? 20;

          if (filterBy === "symbol") {
            // Server-side exact symbol match
            const symbolResult = await client.get<Record<string, unknown>>(paths.marketData("search"), {
              InternalSymbolFull: searchQuery.toUpperCase(),
              pageNumber: searchPage,
              pageSize: searchPageSize,
            });
            const symbolItems = symbolResult.items as Array<Record<string, unknown>> | undefined;
            if (symbolItems && symbolItems.length > 0) {
              return output(symbolResult);
            }
            // Fall back to name search if symbol returned nothing
          }

          // Server-side name filter via internalInstrumentDisplayName
          return output(await client.get(paths.marketData("search"), {
            internalInstrumentDisplayName: searchQuery,
            pageNumber: searchPage,
            pageSize: searchPageSize,
          }));
        }
        case "instrument": {
          const instrumentCache = new TtlCache<unknown>();
          return output(await fetchInstrumentsBatch(client, paths, requireArg(rest, 0, "ids"), instrumentCache));
        }
        case "rates":
          return output(await client.get(paths.marketData("instruments/rates"), {
            instrumentIds: requireArg(rest, 0, "ids"),
          }));
        case "candles": {
          const id = requireArg(rest, 0, "instrumentId");
          const interval = flag(f, "interval") ?? "OneDay";
          const count = flagNum(f, "count") ?? 100;
          const direction = flag(f, "direction") ?? "desc";
          const raw = await client.get(
            paths.marketData(`instruments/${id}/history/candles/${direction}/${interval}/${count}`),
          );
          return output(flattenCandles(raw));
        }
        case "ref":
          return output(await client.get(paths.marketData(
            requireArg(rest, 0, "type").replace("_", "-"),
          )));
        case "status": {
          const symbols = requireArg(rest, 0, "symbols").split(",").map((s: string) => s.trim().toUpperCase()).filter(Boolean);
          const statuses: Array<Record<string, unknown>> = [];
          for (const symbol of symbols) {
            const result = await client.get<Record<string, unknown>>(paths.marketData("search"), {
              InternalSymbolFull: symbol,
              pageSize: 1,
              pageNumber: 1,
            });
            const items = result.items as Array<Record<string, unknown>> | undefined;
            if (!items || items.length === 0) {
              statuses.push({ symbol, found: false });
              continue;
            }
            const item = items[0];
            statuses.push({
              symbol,
              found: true,
              instrumentId: item.internalInstrumentId ?? item.instrumentId,
              displayName: item.internalInstrumentDisplayName ?? item.instrumentDisplayName,
              isCurrentlyTradable: item.isCurrentlyTradable ?? null,
              isExchangeOpen: item.isExchangeOpen ?? null,
              isBuyEnabled: item.isBuyEnabled ?? null,
              exchangeName: item.internalExchangeName ?? null,
              assetClass: item.internalAssetClassName ?? null,
            });
          }
          return output(statuses);
        }
        default:
          error(`Unknown market subcommand: ${sub}. Try: search, instrument, rates, candles, ref, status`);
      }
      break;

    case "portfolio":
      switch (sub) {
        case "positions": {
          let positions = flattenPositions(await client.get(paths.portfolio()));
          const posIds = extractPositionIds(positions);
          if (posIds.length > 0) {
            try {
              const posCache = new TtlCache<unknown>();
              positions = (await enrichWithNames(client, paths, posIds.join(","), positions, posCache)) as unknown[];
            } catch {
              // Best-effort
            }
          }
          return output(positions);
        }
        case "pnl": {
          const pnl = flattenPnl(await client.get(paths.pnl())) as Record<string, unknown>;
          if (Array.isArray(pnl.positions) && pnl.positions.length > 0) {
            const pnlPosIds = extractPositionIds(pnl.positions);
            if (pnlPosIds.length > 0) {
              try {
                const pnlCache = new TtlCache<unknown>();
                pnl.positions = (await enrichWithNames(client, paths, pnlPosIds.join(","), pnl.positions, pnlCache)) as unknown[];
              } catch {
                // Best-effort
              }
            }
          }
          return output(pnl);
        }
        case "order": {
          const lookup = orderLookupParams(rest[0], flag(f, "reference-id"));
          if (!lookup) error("Provide exactly one of <orderId> or --reference-id");
          return output(await client.get(paths.orderLookup(), lookup));
        }
        case "history": {
          const historyResult = await client.get(paths.tradeHistory(), {
            minDate: flag(f, "min-date"),
            page: flagNum(f, "page"),
            pageSize: flagNum(f, "page-size"),
          });
          if (f["include-names"] === "true") {
            const { items, wrapper } = extractTradeHistoryItems(historyResult);
            if (items.length > 0) {
              const historyIds = items
                .map((item) => {
                  if (typeof item !== "object" || item === null) return undefined;
                  const rec = item as Record<string, unknown>;
                  return rec.instrumentID ?? rec.InstrumentID;
                })
                .filter((id) => id !== undefined)
                .map(String);
              if (historyIds.length > 0) {
                try {
                  const uniqueIds = [...new Set(historyIds)].join(",");
                  const historyCache = new TtlCache<unknown>();
                  const enriched = (await enrichWithNames(client, paths, uniqueIds, items, historyCache)) as unknown[];
                  if (wrapper && typeof historyResult === "object" && historyResult !== null) {
                    return output({ ...(historyResult as Record<string, unknown>), [wrapper]: enriched });
                  }
                  return output(enriched);
                } catch {
                  // Best-effort
                }
              }
            }
          }
          return output(historyResult);
        }
        default:
          error(`Unknown portfolio subcommand: ${sub}. Try: positions, pnl, order, history`);
      }
      break;

    case "trade":
      switch (sub) {
        case "open":
        case "open-units":
        case "limit": {
          const input = orderInputFromFlags(f);
          if (input.transaction === undefined) error("Must specify --buy or --sell");
          if (sub === "limit") {
            input.orderType = "mit";
            input.triggerRate = flagNum(f, "rate") ?? error("--rate is required");
          }
          const built = buildOrderRequest(input);
          if (!built.ok) error(`Invalid order: ${built.error}`);
          return output(await client.post(paths.orders(), built.body));
        }
        case "close": {
          const closePositionId = Number(requireArg(rest, 0, "positionId"));
          let closeInstrumentId = flagNum(f, "instrument");
          if (closeInstrumentId === undefined) {
            const portfolio = await client.get<unknown>(paths.portfolio());
            closeInstrumentId = lookupInstrumentId(portfolio, closePositionId);
            if (closeInstrumentId === undefined) {
              error(`Could not find position ${closePositionId} in portfolio. Use --instrument <id> to specify.`);
            }
          }
          return output(await client.post(
            paths.trading(`market-close-orders/positions/${closePositionId}`),
            buildClosePositionBody(closeInstrumentId, flagNum(f, "units")),
          ));
        }
        case "cancel": {
          const cancelOrderId = requireArg(rest, 0, "orderId");
          if (flag(f, "type") === "close") {
            return output(await client.delete(paths.trading(`market-close-orders/${cancelOrderId}`)));
          }
          return output(await client.delete(paths.orders(cancelOrderId)));
        }
        case "update": {
          const positionId = requireArg(rest, 0, "positionId");
          const built = buildUpdatePositionRequest({
            stopLossRate: flagNum(f, "stop-loss"),
            takeProfitRate: flagNum(f, "take-profit"),
            stopLossType: f["trailing"] === "true" ? "trailing" : undefined,
            clearStopLoss: f["clear-stop-loss"] === "true" ? true : undefined,
            clearTakeProfit: f["clear-take-profit"] === "true" ? true : undefined,
          });
          if (!built.ok) error(`Invalid update: ${built.error}`);
          return output(await client.patch(paths.position(positionId), built.body));
        }
        default:
          error(`Unknown trade subcommand: ${sub}. Try: open, open-units, limit, close, cancel, update`);
      }
      break;

    case "social":
      switch (sub) {
        case "search":
          return output(await client.get(paths.social("people/search"), {
            period: flag(f, "period") ?? error("--period is required"),
            isPopularInvestor: f["popular-investor"] === "true" ? true : undefined,
            page: flagNum(f, "page"),
            pageSize: flagNum(f, "page-size"),
          }));
        case "user": {
          const username = requireArg(rest, 0, "username");
          const view = requireArg(rest, 1, "view");
          const viewMap: Record<string, string> = {
            portfolio: `people/${username}/portfolio/live`,
            gain: `people/${username}/gain`,
            tradeinfo: `people/${username}/tradeinfo`,
            "daily-gain": `people/${username}/daily-gain`,
          };
          const path = viewMap[view];
          if (!path) error(`Unknown view: ${view}. Try: portfolio, gain, tradeinfo, daily-gain`);
          return output(await client.get(paths.social(path)));
        }
        case "copiers":
          return output(await client.get(paths.piData("copiers")));
        default:
          error(`Unknown social subcommand: ${sub}. Try: search, user, copiers`);
      }
      break;

    case "watchlist":
      switch (sub) {
        case "list":
          return output(await client.get(paths.watchlists()));
        case "get":
          return output(await client.get(
            paths.watchlists(requireArg(rest, 0, "watchlistId")),
          ));
        case "create":
          return output(await client.post(paths.watchlists(), undefined, {
            name: requireArg(rest, 0, "name"),
          }));
        case "delete":
          return output(await client.delete(
            paths.watchlists(requireArg(rest, 0, "watchlistId")),
          ));
        case "add-items": {
          const wlId = requireArg(rest, 0, "watchlistId");
          const items = toWatchlistItems(requireArg(rest, 1, "instrumentIds"));
          return output(await client.post(paths.watchlists(`${wlId}/items`), items));
        }
        case "remove-items": {
          const wlId = requireArg(rest, 0, "watchlistId");
          const items = toWatchlistItems(requireArg(rest, 1, "instrumentIds"));
          return output(await client.delete(paths.watchlists(`${wlId}/items`), items));
        }
        case "rename": {
          const wlId = requireArg(rest, 0, "watchlistId");
          const newName = requireArg(rest, 1, "name");
          return output(await client.put(paths.watchlists(wlId), undefined, { newName }));
        }
        case "rank": {
          const wlId = requireArg(rest, 0, "watchlistId");
          const newRank = Number(requireArg(rest, 1, "rank"));
          return output(await client.put(paths.watchlists(`rank/${wlId}`), undefined, { newRank }));
        }
        default:
          error(`Unknown watchlist subcommand: ${sub}. Try: list, get, create, delete, add-items, remove-items, rename, rank`);
      }
      break;

    case "agent-portfolio": {
      const actionMap: Record<string, AgentPortfolioAction> = {
        list: "list",
        scopes: "list_scopes",
        create: "create",
        delete: "delete",
        "create-token": "create_token",
        "revoke-token": "revoke_token",
        "update-token": "update_token",
      };
      const action = actionMap[sub ?? ""];
      if (!action) {
        error(`Unknown agent-portfolio subcommand: ${sub}. Try: ${Object.keys(actionMap).join(", ")}`);
      }
      return output(await runAgentPortfolioAction(client, paths, {
        action,
        agentPortfolioId: rest[0],
        userTokenId: rest[1],
        agentPortfolioName: flag(f, "name"),
        agentPortfolioDescription: flag(f, "description"),
        investmentAmountInUsd: flagNum(f, "amount"),
        userTokenName: flag(f, "token-name"),
        scopeNames: flagList(f, "scopes"),
        ipsWhitelist: flagList(f, "ips"),
        expiresAt: flag(f, "expires-at"),
      }));
    }

    case "discovery":
      switch (sub) {
        case "curated":
          return output(await client.get(paths.discovery("curated-lists")) ?? []);
        case "recommendations": {
          const discoveryResult = await client.get(
            paths.discovery(`market-recommendations/${flagNum(f, "count") ?? 10}`),
          );
          return output(discoveryResult ?? { recommendations: [], message: "No recommendations available for this account." });
        }
        default:
          error(`Unknown discovery subcommand: ${sub}. Try: curated, recommendations`);
      }
      break;

    case "rate-limit": {
      const status = client.getRateLimitStatus();
      return output({
        GET: { remaining: status.GET.remaining, limit: status.GET.limit, resetInSeconds: Math.ceil(status.GET.resetInMs / 1000) },
        WRITE: { remaining: status.WRITE.remaining, limit: status.WRITE.limit, resetInSeconds: Math.ceil(status.WRITE.resetInMs / 1000) },
      });
    }

    default:
      error(`Unknown command: ${command}. Run 'etoro-cli help' for usage.`);
  }
}
