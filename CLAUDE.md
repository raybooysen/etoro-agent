# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Change Checklist

**Every code change must be end-to-end.** Before a change is considered complete, all applicable items must be done:

- [ ] **MCP tool** (`src/tools/*.ts`) — update tool registration, params, handler logic
- [ ] **CLI** (`src/cli.ts`) — update matching command, flags, output formatting
- [ ] **Unit tests** — for any new/changed exported functions (`tests/unit/`)
- [ ] **Integration tests** — against live API if endpoint behavior changed (`tests/integration/`)
- [ ] **SKILL.md** (`skills/etoro-agent/SKILL.md`) — MCP tools reference table, CLI command reference, workflow examples
- [ ] **README.md** — CLI examples, MCP tools table, limitations
- [ ] **CLAUDE.md** — architecture section if new files/patterns added
- [ ] **Build** — `npm run build` passes
- [ ] **Tests** — `npm test` and `npx vitest run tests/integration/` both pass
- [ ] **PR** — all changes go through a pull request. Never commit directly to main.

Partial changes (e.g. fixing the MCP tool but not the CLI, or updating code but not docs) are not acceptable. Both interfaces share the same codebase and must stay in sync.

## Git Workflow

- **Never commit directly to main.** All changes must go through a pull request.
- Create a feature/fix branch from main (e.g. `fix/search-filtering`, `feat/flatten-positions`).
- Each PR must reference a GitHub issue using `Closes #N` in the PR body so issues auto-close on merge.
- If no issue exists for the work, create one first.
- Rebase on main if the PR has merge conflicts before requesting review.


## Releases

Merging to `main` publishes to npm automatically (`.github/workflows/publish.yml`, npm trusted publishing). The workflow first runs the full CI build (`ci.yml` via `workflow_call`: lint, build, tests on Node 22/24/26, coverage thresholds); the publish job `needs` it, so **a failed build fails the release and nothing is published**. `ci.yml` itself only triggers on pull requests — on `main` it runs solely as part of the release workflow.

- **Default — patch:** if `package.json`'s version is already on npm, the workflow runs `npm version patch`, commits `chore: release vX.Y.Z`, publishes, and pushes the commit and tag.
- **Deliberate minor/major:** set the version in the PR itself (`npm version 2.0.0 --no-git-tag-version`, commit `package.json` + `package-lock.json`). Because that version isn't on npm yet, the workflow publishes it as-is, tags `vX.Y.Z`, and creates a GitHub Release with generated notes.
- Breaking changes (removed/renamed MCP tools, changed tool params or CLI flags) **must** bump the major version this way — otherwise they ship as a patch.
- The MCP server reports the `package.json` version to clients (`src/server.ts`), so no other file needs a version bump.
## Releases

Every merge to `main` triggers `.github/workflows/publish.yml`, which bumps the patch version, publishes to npm, then pushes the `chore: release vX.Y.Z` commit and tag (only after a successful publish).

Publishing uses **npm trusted publishing (OIDC)** — there is no `NPM_TOKEN` secret. The trusted publisher is configured on npmjs.com for repo `raybooysen/etoro-agent`, workflow `publish.yml`. The job needs `id-token: write`, Node >= 22.14 and npm >= 11.5.1. If the workflow file is renamed, update the trusted publisher on npmjs.com or publishing will fail with `E404`.

## Project Overview

MCP server and CLI for the eToro Public API. Provides 17 MCP tools and a full CLI covering trading execution, portfolio management, market data, social/copy trading, watchlists, discovery, and agent portfolios. Two entry points: `src/index.ts` (MCP via stdio) and `src/cli.ts` (CLI).

## Tech Stack

- **Runtime:** Node.js 22+ (ESM via `"type": "module"`)
- **Language:** TypeScript 6.0+ with `NodeNext` module resolution (`tsconfig.json` sets `"types": ["node"]` — TS 6 no longer auto-includes `@types/*`)
- **MCP SDK:** `@modelcontextprotocol/sdk` v1.x (`McpServer` from `@modelcontextprotocol/sdk/server/mcp.js`)
- **Validation:** Zod (required peer dep of the SDK)
- **Test:** Vitest (coverage thresholds enforced: 78% statements, 65% branches, 90% functions, 79% lines)
- **Transport:** stdio (spawned by MCP clients as a child process)

### Known gaps

- **`src/cli.ts` has partial coverage.** Unit tests exercise a representative sample of CLI commands (help, identity, market search, the trade/portfolio-order/watchlist/agent-portfolio commands, unknown-subcommand error, missing-required-arg error, table-output fallback) rather than every command in every group (market, portfolio, social, discovery, etc.). This is an accepted, documented scope boundary — not a defect — and is the main reason the overall branch-coverage threshold sits at 65% rather than higher.

## Commands

```bash
npm run build          # tsc + chmod +x dist/index.js dist/cli.js
npm run dev            # tsx src/index.ts (hot-reload MCP server)
npm run start          # node dist/index.js (MCP server)
npm run cli            # tsx src/cli.ts (CLI dev mode)
npm test               # vitest run (unit tests only, excludes integration)
npm run test:watch     # vitest (watch mode)
npm run test:coverage  # vitest run --coverage
npm run lint           # eslint
```

Run a single test file: `npx vitest run tests/unit/utils/cache.test.ts`
Run integration tests (requires `.env` with demo public/private keys): `npx vitest run tests/integration/` — the trading suite opens and closes a small demo BTC position and places/cancels a pending order (with an `afterAll` cleanup).

## Architecture

```
src/
  index.ts              # MCP entry point — stdio transport, signal handling
  cli.ts                # CLI entry point — command routing, JSON output
  server.ts             # Creates McpServer, wires all tool registrations
  client.ts             # EtoroClient — fetch wrapper with auth headers, rate limiting, retry on 429
  config.ts             # Loads config from env vars + CLI args (CLI wins), validates with Zod
                        #   + deprecated ETORO_API_KEY/ETORO_USER_KEY (--api-key/--user-key) fallbacks with a stderr warning
  tools/
    identity.ts         # get_identity
    market-data.ts      # search_instruments, get_instruments, get_rates, get_candles, get_reference_data, get_market_status
                        #   + enrichWithNames() — cross-references instrument metadata into responses
                        #   + flattenCandles() — unwraps nested candle response, defaults null volume to 0
    trading.ts          # open_order (v2 orders), close_position (v1), manage_order (cancel / cancel close / update SL/TP)
                        #   + buildOrderRequest(), buildUpdatePositionRequest(), buildClosePositionBody() — shared with CLI
    portfolio.ts        # get_portfolio (order view uses v2 orders:lookup), get_trade_history
                        #   + orderLookupParams() — orderId XOR referenceId
                        #   + flattenPnl() — flattens clientPortfolio into TotalEquity/TotalPnL/Cash
                        #   + flattenPositions() — extracts positions array, promotes nested P&L fields
    social.ts           # search_people, get_user_info
    watchlists.ts       # manage_watchlists (15 endpoints multiplexed via action param)
                        #   + toWatchlistItems() — "1,2" -> [{ itemId, itemType: "Instrument" }]
    discovery.ts        # get_discovery
    agent-portfolios.ts # manage_agent_portfolios (multiplexed via action param; create/token create+update use v2)
                        #   + runAgentPortfolioAction() — shared with CLI
  types/
    api.ts              # Zod schemas for request bodies: v2 order input (with cross-field rules), position update,
                        #   close position, watchlist items, v2 agent portfolio/token requests; formatIssues()
    config.ts           # Config Zod schema + types
    errors.ts           # EtoroApiError class
  utils/
    path-resolver.ts    # Demo/real path resolution (handles asymmetric API path patterns)
    rate-limiter.ts     # Sliding-window rate limiter (GET: 60/min, WRITE: 20/min)
    cache.ts            # TTL cache for reference data
    formatters.ts       # jsonContent, textContent, errorContent MCP response helpers
    table-formatter.ts  # ASCII table formatter for CLI output
```

### Key patterns

- **Tool registration:** Each tool group file exports a `registerXxxTools(server, client, paths)` function. `server.ts` calls all of them.
- **CLI parity:** Every MCP tool must have a corresponding CLI command in `src/cli.ts`. Both must use the same underlying client calls and response processing (flattening, enrichment).
- **Demo vs Real routing:** `PathResolver` encapsulates the asymmetric path patterns (see the path asymmetry table below). The environment is set via config, not per-request.
- **Shared request builders:** Validation and body construction for orders, SL/TP updates, closes, watchlist items and agent portfolios live in exported helpers (`buildOrderRequest`, `toWatchlistItems`, `runAgentPortfolioAction`, …) that both the MCP tool and the CLI call. Don't build these bodies inline in `cli.ts`.
- **Multiplexed tools:** High-endpoint-count categories (watchlists: 15 endpoints, agent portfolios: 7) are collapsed into single MCP tools with an `action` enum parameter.
- **Error handling:** Every tool handler wraps in try/catch and returns `errorContent(...)` on failure — never throws.
- **Caching:** Reference data (instrument types, exchanges, industries) cached 24h. Instrument metadata cached 1h. Trading/portfolio/rates never cached.
- **Response flattening:** The eToro API returns nested/wrapped objects. Helper functions (`flattenCandles`, `flattenPnl`, `flattenPositions`) unwrap these before returning to the user. Both MCP tools and CLI must apply the same flattening.
- **Instrument enrichment:** `enrichWithNames()` cross-references instrument metadata to add `instrumentDisplayName` and `symbolFull` to responses. Used in `get_rates` (opt-in via `includeNames`) and `get_portfolio` positions (always-on).
- **SDK imports use `.js` extensions:** e.g., `import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"` — required by NodeNext resolution.

### Search behavior

The eToro API does **not** support free-text search. The `searchText` parameter is ignored. Instead:

- **Symbol search (default):** Uses `InternalSymbolFull` query param for exact server-side filtering (e.g. `AAPL`, `BTC`). Returns only matching instruments.
- **Name search (fallback):** Client-side substring matching on `instrumentDisplayName`, `symbolFull`, and `internalSymbolFull`. Fetches up to 3 pages (300 items) from the API and filters locally.
- The MCP tool exposes this via `filterBy: "symbol" | "name"` (default: `"symbol"`).
- The CLI uses `--filter-by symbol|name`.

## Configuration

Config is loaded from environment variables with optional CLI argument overrides (CLI wins):

| Config | Env Var | CLI Arg | Required | Default |
|--------|---------|---------|----------|---------|
| Public key | `ETORO_PUBLIC_KEY` | `--public-key` | Yes | — |
| Private key | `ETORO_PRIVATE_KEY` | `--private-key` | Yes | — |
| Environment | `ETORO_ENVIRONMENT` | `--environment` | No | `demo` |

eToro's UI calls the two credentials **public key** (→ `x-api-key` header) and **private key** (→ `x-user-key` header). The legacy env vars `ETORO_API_KEY` / `ETORO_USER_KEY` and flags `--api-key` / `--user-key` are still accepted as deprecated fallbacks (new names win; a warning is written to stderr).

eToro API keys are environment-specific (you choose Demo or Real when generating). The server routes to demo or real API paths based on the configured environment. If there's a key/environment mismatch, the eToro API returns the error.

## eToro API

**Base URL:** `https://public-api.etoro.com`

### Authentication (every request)

| Header | Source |
|--------|--------|
| `x-api-key` | Config `publicKey` (eToro "public key") |
| `x-user-key` | Config `privateKey` (eToro "private key") |
| `x-request-id` | `crypto.randomUUID()` per request |

### Rate limits (rolling 1-minute window)

- **60 req/min** — GET (market data, portfolio, social, watchlist reads)
- **20 req/min** — Write operations (trade execution, watchlist mutations, posts)
- Client proactively enforces rate limits via sliding-window tracker. Retries on 429 with exponential backoff (max 3 attempts).

### Path asymmetry (demo vs real)

| Category | Demo | Real |
|----------|------|------|
| Open / cancel orders (v2) | `/api/v2/trading/execution/demo/orders[/{orderId}]` | `/api/v2/trading/execution/orders[/{orderId}]` |
| Order lookup (v2) | `/api/v2/trading/info/demo/orders:lookup` | `/api/v2/trading/info/orders:lookup` |
| Position SL/TP update (v2) | `/api/v2/trading/demo/positions/{id}` | `/api/v2/trading/positions/{id}` |
| Close position / cancel close (v1) | `/api/v1/trading/execution/demo/market-close-orders/...` | `/api/v1/trading/execution/market-close-orders/...` |
| Portfolio | `/api/v1/trading/info/demo/portfolio` | `/api/v1/trading/info/portfolio` |
| PnL | `/api/v1/trading/info/demo/pnl` | `/api/v1/trading/info/real/pnl` |
| Trade history | `/api/v1/trading/info/trade/demo/history` | `/api/v1/trading/info/trade/history` |

Agent portfolios: list / delete / revoke token on `/api/v1/agent-portfolios…`; create, create token, update token and scopes on `/api/v2/agent-portfolios…`.

### API response conventions

**All responses use camelCase field names** (not PascalCase). Responses are wrapped in objects, not bare arrays:

| Endpoint | Response shape | Key fields |
|----------|---------------|------------|
| Search | `{ items: [...], totalItems, page, pageSize }` | `instrumentId` |
| Instruments | `{ instrumentDisplayDatas: [...] }` | `instrumentID`, `instrumentDisplayName` |
| Rates | `{ rates: [...] }` | `instrumentID`, `ask`, `bid`, `lastExecution` |
| Candles | `{ candles: [{ candles: [...] }] }` | `open`, `high`, `low`, `close`, `volume` |
| Portfolio | `{ clientPortfolio: { positions: [...], credit, unrealizedPnL } }` | `positionID`, `instrumentID` |
| Instrument types | `{ instrumentTypes: [...] }` | `instrumentTypeID` |
| Exchanges | `{ exchangeInfo: [...] }` | `exchangeID` |
| Stock industries | `{ stocksIndustries: [...] }` | — |

**Request body conventions:**
- **v2 order body:** camelCase — `action: "open"` (only value supported), `transaction` (`buy`/`sellShort`), exactly one of `instrumentId`/`symbol`, exactly one of `amount`/`units`, `orderType` (`mkt`/`mit`/`limitIOC`), `triggerRate` (mit only), `limitRate` (limitIOC only), `stopLossRate` (required for leverage>1, sellShort, trailing), `takeProfitRate`, `stopLossType` (`fixed`/`trailing`). Response `{ token, orderId, referenceId }` = accepted, not executed. `x-request-id` doubles as the idempotency key and comes back as `referenceId`.
- **Order lifecycle:** poll `orders:lookup` — `status.id` 3 Filled / 5 PartiallyFilled / 4 Rejected / 7 Canceled; 1, 2, 11, 12 in flight. A freshly placed order can briefly return "Order category … not found". Only pending orders (11/12) can be cancelled; cancellation is async.
- **v1 close body:** PascalCase `{ InstrumentId, UnitsToDeduct? }` (lowercase "d").
- **v2 position update body:** `{ stopLossRate?, takeProfitRate?, stopLossType?, clearStopLoss?, clearTakeProfit? }` — at least one required.
- **Watchlists:** create/create-as-default take `?name=`, rename is `PUT /watchlists/{id}?newName=`, rank is `PUT /watchlists/rank/{id}?newRank=`; item bodies are `[{ itemId, itemType: "Instrument" }]`.
- **Pagination varies:** `pageNumber`/`pageSize` (search), `page`/`pageSize` (people, trade history)
- **Trade history** requires `minDate` query param in `YYYY-MM-DD` format

### Known API limitations

- **v1 open/limit order endpoints were removed** (`market-open-orders/by-amount|by-units`, `limit-orders`, and v1 order-info lookups). Use the v2 unified orders endpoint; old "limit orders" map to `orderType: "mit"` + `triggerRate`.
- **Social feeds were removed** (`/feeds/*`, `/reactions/{id}/comment`) — there is no replacement in the Public API.
- **Agent portfolios require account enablement** — otherwise the API returns 403 "agent portfolio feature is not enabled".
- **Search `fields` param:** the spec marks `fields` as required on `/market-data/search`, but the live API still accepts requests without it (verified by integration tests).
- **Source of truth:** the OpenAPI spec at `https://api-portal.etoro.com/api-reference/openapi.json` (needs a browser User-Agent — Cloudflare blocks plain curl) and the changelog at `https://api-portal.etoro.com/core/changelog.md`.
- **No free-text search.** The `searchText` parameter is ignored. Use `InternalSymbolFull` for server-side symbol filtering, or fetch + filter client-side for name search.
- **Instrument IDs are not stable.** Do not hardcode instrument IDs — always use `search_instruments` to discover IDs at runtime.
- **No batch instrument lookup.** The `/market-data/instruments` endpoint only supports one instrument ID per request. `fetchInstrumentsBatch()` transparently fans out multiple IDs into individual requests with 100ms delay between each, merging the results. This is rate-limit aware via the existing sliding-window tracker.

## Documentation files

Changes must be reflected across all documentation:

| File | Purpose | Update when |
|------|---------|-------------|
| `CLAUDE.md` | Developer guide, architecture, API conventions | New files, patterns, or API discoveries |
| `README.md` | User-facing: installation, CLI examples, MCP tools table | New commands, params, or limitations |
| `skills/etoro-agent/SKILL.md` | AI agent skill: workflows, tool reference, CLI reference | Any tool/CLI change |

## MCP Client Configuration

```json
{
  "mcpServers": {
    "etoro": {
      "command": "node",
      "args": ["dist/index.js"],
      "env": {
        "ETORO_PUBLIC_KEY": "your-public-key",
        "ETORO_PRIVATE_KEY": "your-private-key",
        "ETORO_ENVIRONMENT": "demo"
      }
    }
  }
}
```
