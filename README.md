# etoro-agent

[![CI](https://github.com/raybooysen/etoro-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/raybooysen/etoro-agent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-brightgreen)](https://nodejs.org)

MCP server and CLI for the [eToro Public API](https://api-portal.etoro.com/). Two interfaces, one codebase — use the **MCP server** from AI assistants (Claude Desktop, Claude Code, Cursor, OpenClaw, Windsurf) or the **CLI** from your terminal, scripts, and agents.

## Table of Contents

- [Features](#features)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Migrating from 1.x](#migrating-from-1x)
- [CLI Reference](#cli-reference)
  - [Identity](#identity)
  - [Market Data](#market-data)
  - [Portfolio](#portfolio)
  - [Trading](#trading)
  - [Social](#social)
  - [Watchlists](#watchlists)
  - [Discovery](#discovery)
  - [Agent Portfolios](#agent-portfolios)
- [MCP Server Setup](#mcp-server-setup)
  - [Claude Desktop](#claude-desktop)
  - [Claude Code](#claude-code)
  - [OpenClaw](#openclaw)
  - [Cursor](#cursor)
  - [Windsurf](#windsurf)
  - [Dual Environment](#dual-environment-demo--real)
- [MCP Tools Reference](#mcp-tools-reference)
- [Demo vs Real](#demo-vs-real)
- [Rate Limits](#rate-limits)
- [Error Handling](#error-handling)
- [Development](#development)
- [License](#license)

## Features

| Category | Capabilities |
|----------|-------------|
| **Market Data** | Search instruments, live rates, historical candles (OHLC), closing prices, reference data (exchanges, industries, instrument types) |
| **Trading** | Orders by amount or units (market, market-if-touched pending orders, limit IOC), stop-loss/take-profit (incl. trailing), modify SL/TP on open positions, close positions (full or partial), cancel orders. Demo and real environments. |
| **Portfolio** | Current positions, P&L summary, order status and resulting positions, closed trade history |
| **Social** | Discover/search traders, public portfolios, gain metrics, daily performance, copier data |
| **Watchlists** | Full CRUD — create, rename, delete, reorder, add/remove instruments, default and public watchlists |
| **Discovery** | Curated investment lists, personalized market recommendations |
| **Agent Portfolios** | List/create/delete agent portfolios, manage user tokens and scopes |

## Prerequisites

- **Node.js 22+**
- **eToro API keys** — generated in your eToro account at [Settings > Trading > API Key Management](https://www.etoro.com/settings/trading). Each key has two parts:
  - **Public key** (sent as the `x-api-key` header) — identifies the application
  - **Private key** (sent as the `x-user-key` header) — identifies your account

Use the copy icon next to each value — the on-screen text may be truncated. When creating a key, you choose:
- **Environment** — Demo or Real (keys are environment-specific)
- **Permissions** — Read (portfolio, market data) or Read+Write (trading, watchlists)
- **IP Whitelist** — optional restriction to specific IPs
- **Expiration** — optional expiry date

## Installation

```bash
git clone https://github.com/raybooysen/etoro-agent.git
cd etoro-agent
npm install
npm run build
```

## Configuration

Both the CLI and MCP server accept configuration via environment variables with optional CLI argument overrides. CLI arguments take priority.

| Config | Env Var | CLI Arg | Required | Default |
|--------|---------|---------|----------|---------|
| Public key | `ETORO_PUBLIC_KEY` | `--public-key` | Yes | — |
| Private key | `ETORO_PRIVATE_KEY` | `--private-key` | Yes | — |
| Environment | `ETORO_ENVIRONMENT` | `--environment` | No | `demo` |

Set environment variables once to avoid repeating credentials:

```bash
export ETORO_PUBLIC_KEY=your-public-key
export ETORO_PRIVATE_KEY=your-private-key
export ETORO_ENVIRONMENT=demo
```

> **Upgrading?** The old names `ETORO_API_KEY` / `ETORO_USER_KEY` (and `--api-key` / `--user-key`) still work but are deprecated and print a warning. Rename them to the public/private names above.

Or pass inline with any command:

```bash
etoro-cli identity --public-key your-public-key --private-key your-private-key
```

## Migrating from 1.x

Version 2.0 moves to eToro's current Public API. eToro **removed** the v1 order endpoints and the social feed endpoints, so 1.x can no longer place, cancel or look up orders, and its feed tools fail.

| Area | 1.x | 2.0 |
|------|-----|-----|
| Credentials | `ETORO_API_KEY` / `ETORO_USER_KEY`, `--api-key` / `--user-key` | `ETORO_PUBLIC_KEY` / `ETORO_PRIVATE_KEY`, `--public-key` / `--private-key` (old names still work, with a deprecation warning) |
| `open_order` | `order_type`, `InstrumentID`, `IsBuy`, `Leverage`, `Amount` / `AmountInUnits`, `StopLossRate`, `TakeProfitRate`, `IsTslEnabled` | `transaction` (`buy`/`sellShort`), `instrumentId` or `symbol`, `amount` or `units`, `leverage`, `orderType`, `stopLossRate`, `takeProfitRate`, `stopLossType: "trailing"` |
| Limit orders | `manage_order` `place_limit_order` with `Rate` | `open_order` with `orderType: "mit"` and `triggerRate` (CLI: `trade limit --rate` still works) |
| Cancel orders | `cancel_open_order` / `cancel_limit_order` | `cancel_order` |
| Modify SL/TP | not supported (close and reopen) | `manage_order` `update_position` / `etoro-cli trade update` |
| `close_position` | `InstrumentID`, `UnitsToDeduct` | `instrumentId`, `unitsToDeduct` |
| Order status | `get_portfolio` `view: "order"` + `orderId` | same, plus `referenceId`; returns the v2 lookup (`status.id`, `positionExecutions`) |
| CLI `trade open` | `--leverage` and `--amount` required | `--leverage` optional (default 1); `--amount` **or** `--units`; `--symbol` accepted |
| CLI `trade cancel` | `--type limit\|market` | `--type close` (cancel a pending close order); default cancels an open order |
| Feeds | `get_feeds`, `create_post`, `etoro-cli feed` | removed — eToro no longer offers these endpoints |
| Agent portfolios | `create` with `name`; tokens via `tokenSettings` JSON | v2 fields: `agentPortfolioName`, `investmentAmountInUsd`, `userTokenName`, `scopeNames`, …; new `list_scopes` |

Orders are now **asynchronous**: `open_order` returns `{ orderId, referenceId }` once the order is *accepted*. Confirm it filled with `get_portfolio` (`view: "order"`) / `etoro-cli portfolio order <orderId>`.

---

## CLI Reference

The CLI outputs JSON to stdout and errors to stderr. Exit code 0 on success, 1 on failure. Pipe output to `jq` for filtering or to other tools for processing.

```
etoro-cli <command> [subcommand] [args] [options]
etoro-cli help
```

### Identity

Get the authenticated user's account information.

```bash
etoro-cli identity
```

### Market Data

#### Search instruments

Search for stocks, crypto, ETFs, indices, commodities, and currencies by symbol or name.

```bash
# Search by symbol (default — exact server-side match)
etoro-cli market search AAPL

# Search by name (client-side substring match)
etoro-cli market search Apple --filter-by name

# Paginate results
etoro-cli market search TSLA --page 1 --page-size 5
```

#### Get instrument metadata

Retrieve detailed metadata for instruments by their IDs. Multiple IDs are automatically fetched individually and merged (the eToro API only supports one ID per request).

```bash
# Single instrument
etoro-cli market instrument 1137

# Multiple instruments (auto-fans out into individual requests with rate limiting)
etoro-cli market instrument 1137,1001,1003
```

#### Get live rates

Get current market prices for instruments.

```bash
# Single instrument
etoro-cli market rates 1

# Multiple instruments (max 100, look up IDs with: etoro-cli market search <name>)
etoro-cli market rates <id1>,<id2>,<id3>
```

#### Get historical candles

Retrieve OHLC candle data for charting and analysis.

```bash
# Default: 100 daily candles, newest first
etoro-cli market candles 1

# 1-hour candles, last 50
etoro-cli market candles 1 --interval OneHour --count 50

# 5-minute candles, oldest first
etoro-cli market candles 1 --interval FiveMinutes --count 200 --direction asc
```

**Available intervals:** `OneMinute`, `FiveMinutes`, `TenMinutes`, `FifteenMinutes`, `ThirtyMinutes`, `OneHour`, `FourHours`, `OneDay`, `OneWeek`

#### Get reference data

Retrieve cached reference data (instrument types, exchanges, stock industries).

```bash
etoro-cli market ref instrument-types
etoro-cli market ref exchanges
etoro-cli market ref stocks-industries
```

#### Check market status

Check if instruments are currently tradeable and whether their exchanges are open.

```bash
etoro-cli market status AAPL,BTC,TSLA
```

Returns `isCurrentlyTradable`, `isExchangeOpen`, `isBuyEnabled`, exchange name, and asset class for each symbol. Use this before placing orders to verify the market is open.

### Portfolio

#### View positions

Get all current open positions in your portfolio.

```bash
etoro-cli portfolio positions
```

#### P&L summary

Get profit and loss summary for your portfolio.

```bash
etoro-cli portfolio pnl
```

#### Order status

Check the status of an order and the positions it opened. Orders are processed asynchronously — `trade open` returns once the order is *accepted*, so use this to confirm it filled.

```bash
etoro-cli portfolio order 12345678

# Or look up by the referenceId returned from `trade open`
etoro-cli portfolio order --reference-id 1c94300c-90aa-4303-9d00-dec376d74efb
```

Status IDs: `3` Filled, `5` PartiallyFilled, `4` Rejected (see `status.errorMessage`), `7` Canceled, `1`/`2`/`11`/`12` still in progress (Received/Placed/WaitingForMarket/PendingTriggeredRate). A brand-new order can take a few seconds to appear — retry if you get "not found".

#### Trade history

Get closed trade history. The `--min-date` parameter is required.

```bash
# All trades since January 2025
etoro-cli portfolio history --min-date 2025-01-01

# Paginate
etoro-cli portfolio history --min-date 2025-01-01 --page 2 --page-size 10
```

### Trading

All trading commands route to demo or real API paths based on your configured environment. If you use a demo key with `--environment demo`, trades execute on your virtual portfolio.

Orders use eToro's v2 order API. A successful response (`{ orderId, referenceId, token }`) means the order was **accepted**, not executed — confirm with [`portfolio order`](#order-status).

#### Open a market order

Identify the instrument with `--instrument <id>` **or** `--symbol <ticker>`, and size it with `--amount <usd>` **or** `--units <n>`.

```bash
# Buy $100 of Apple
etoro-cli trade open --symbol AAPL --buy --amount 100

# Buy 0.5 units by instrument ID (look up IDs with `market search`)
etoro-cli trade open --instrument 100000 --buy --units 0.5

# With stop loss and take profit
etoro-cli trade open --symbol AAPL --buy --amount 100 --stop-loss 145.00 --take-profit 200.00

# Trailing stop loss
etoro-cli trade open --symbol AAPL --buy --amount 100 --stop-loss 145.00 --trailing

# Short sell with 2x leverage — leverage > 1 and shorts require --stop-loss
etoro-cli trade open --symbol TSLA --sell --leverage 2 --amount 50 --stop-loss 320.00
```

`--sell` opens a short position (`sellShort`). To exit a long position use [`trade close`](#close-a-position).

#### Pending orders (market-if-touched)

A market-if-touched (`mit`) order waits until the price reaches `--trigger-rate`, then executes at market. This replaces eToro's old limit/stop entry orders and works for both "buy the dip" and "buy the breakout":

```bash
# Buy when price reaches $150
etoro-cli trade open --instrument 1001 --buy --amount 100 --order-type mit --trigger-rate 150.00 \
  --stop-loss 140.00 --take-profit 180.00

# Shorthand: `trade limit --rate` is the same as `--order-type mit --trigger-rate`
etoro-cli trade limit --instrument 1111 --buy --amount 500 --rate 260.00
```

#### Immediate limit orders (limit IOC)

Executes now at `--limit-rate` or better, or is cancelled immediately (the rate must be within 10% of market):

```bash
etoro-cli trade open --symbol AAPL --buy --amount 100 --order-type limitIOC --limit-rate 151.00
```

#### Close a position

```bash
etoro-cli trade close 12345678

# Partial close — close 2 units
etoro-cli trade close 12345678 --units 2
```

#### Modify stop loss / take profit

```bash
# Move stop loss and take profit on an open position
etoro-cli trade update 12345678 --stop-loss 150.00 --take-profit 210.00

# Switch to a trailing stop, or remove the take profit
etoro-cli trade update 12345678 --stop-loss 150.00 --trailing
etoro-cli trade update 12345678 --clear-take-profit
```

#### Cancel an order

Cancel a pending open order (e.g. a `mit` order waiting for its trigger, or an order waiting for the market to open). Cancellation is asynchronous — confirm with `portfolio order` (status `7` = Canceled).

```bash
etoro-cli trade cancel 12345678

# Cancel a pending close order instead
etoro-cli trade cancel 12345678 --type close
```

### Social

#### Search for traders

Discover traders using eToro's search with filters.

```bash
# Find Popular Investors this year
etoro-cli social search --period CurrYear --popular-investor

# Paginate results
etoro-cli social search --period CurrYear --page 1 --page-size 10
```

**Available periods:** `CurrMonth`, `CurrQuarter`, `CurrYear`, `LastYear`, `LastTwoYears`, `OneMonthAgo`, `TwoMonthsAgo`, `ThreeMonthsAgo`, `SixMonthsAgo`, `OneYearAgo`

#### Get user info

View detailed information about a specific trader.

```bash
# Public portfolio
etoro-cli social user sometrader portfolio

# Historical gain metrics
etoro-cli social user sometrader gain

# Trade statistics
etoro-cli social user sometrader tradeinfo

# Daily gain data
etoro-cli social user sometrader daily-gain
```

#### Get copiers

Get copier information for the authenticated user (Popular Investors).

```bash
etoro-cli social copiers
```

### Watchlists

#### List all watchlists

```bash
etoro-cli watchlist list
```

#### Get a specific watchlist

```bash
etoro-cli watchlist get abc123
```

#### Create a watchlist

```bash
etoro-cli watchlist create "Tech Leaders"
```

#### Delete a watchlist

```bash
etoro-cli watchlist delete abc123
```

#### Add instruments to a watchlist

```bash
# Add instruments by ID (look up IDs first with: etoro-cli market search <name>)
etoro-cli watchlist add-items abc123 <id1>,<id2>,<id3>
```

#### Remove instruments from a watchlist

```bash
etoro-cli watchlist remove-items abc123 <id1>,<id2>
```

#### Rename or reorder a watchlist

```bash
etoro-cli watchlist rename abc123 "Tech Leaders 2026"
etoro-cli watchlist rank abc123 1
```

### Discovery

#### Curated investment lists

```bash
etoro-cli discovery curated
```

#### Personalized recommendations

```bash
# Default: 10 recommendations
etoro-cli discovery recommendations

# Custom count
etoro-cli discovery recommendations --count 25
```

### Scripting examples

The CLI outputs JSON, making it easy to use with `jq` and in scripts:

```bash
# Get Apple's current price
etoro-cli market rates 1 | jq '.[0].Ask'

# List instrument IDs from search
etoro-cli market search BTC | jq '.items[].instrumentId'

# Get total P&L
etoro-cli portfolio pnl | jq '.TotalPnL'

# Find Popular Investors with >20% yearly gain (using jq filtering)
etoro-cli social search --period CurrYear --popular-investor --page-size 50 | \
  jq '.items[] | select(.gain > 20) | {userName, gain, riskScore}'
```

### Agent Portfolios

Agent portfolios let an automated agent trade a dedicated portfolio that you copy. **Creating one deducts `--amount` from your account balance.** The feature must be enabled for your eToro account (otherwise eToro returns 403).

```bash
etoro-cli agent-portfolio list
etoro-cli agent-portfolio scopes          # scope names available for user tokens

etoro-cli agent-portfolio create --name Momentum --amount 1000 \
  --token-name momentum-bot --scopes etoro-public:demo:read,etoro-public:demo:write

etoro-cli agent-portfolio create-token <portfolioId> --token-name bot2 --scopes etoro-public:demo:read
etoro-cli agent-portfolio update-token <portfolioId> <tokenId> --ips 203.0.113.10
etoro-cli agent-portfolio revoke-token <portfolioId> <tokenId>
etoro-cli agent-portfolio delete <portfolioId>
```

---

## MCP Server Setup

The MCP server exposes the same eToro API capabilities as 17 MCP tools, accessible from any MCP-compatible client. The server communicates via stdio transport.

### Claude Desktop

Edit your config file:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "etoro": {
      "command": "node",
      "args": ["/absolute/path/to/etoro-agent/dist/index.js"],
      "env": {
        "ETORO_PUBLIC_KEY": "your-public-key",
        "ETORO_PRIVATE_KEY": "your-private-key",
        "ETORO_ENVIRONMENT": "demo"
      }
    }
  }
}
```

Restart Claude Desktop after saving.

### Claude Code

Add via CLI:

```bash
claude mcp add etoro \
  -e ETORO_PUBLIC_KEY=your-public-key \
  -e ETORO_PRIVATE_KEY=your-private-key \
  -e ETORO_ENVIRONMENT=demo \
  -- node /absolute/path/to/etoro-agent/dist/index.js
```

Or add to `~/.claude.json` manually:

```json
{
  "mcpServers": {
    "etoro": {
      "command": "node",
      "args": ["/absolute/path/to/etoro-agent/dist/index.js"],
      "env": {
        "ETORO_PUBLIC_KEY": "your-public-key",
        "ETORO_PRIVATE_KEY": "your-private-key",
        "ETORO_ENVIRONMENT": "demo"
      }
    }
  }
}
```

Verify with `claude mcp list`.

### OpenClaw

Via CLI:

```bash
openclaw mcp set etoro '{"command":"node","args":["/absolute/path/to/etoro-agent/dist/index.js"],"env":{"ETORO_PUBLIC_KEY":"your-public-key","ETORO_PRIVATE_KEY":"your-private-key","ETORO_ENVIRONMENT":"demo"}}'
```

Or add to your OpenClaw config under `mcp.servers`:

```json
{
  "mcp": {
    "servers": {
      "etoro": {
        "command": "node",
        "args": ["/absolute/path/to/etoro-agent/dist/index.js"],
        "env": {
          "ETORO_PUBLIC_KEY": "your-public-key",
          "ETORO_PRIVATE_KEY": "your-private-key",
          "ETORO_ENVIRONMENT": "demo"
        }
      }
    }
  }
}
```

Verify with `openclaw mcp list`.

### Cursor

Create `.cursor/mcp.json` in your workspace root:

```json
{
  "mcpServers": {
    "etoro": {
      "command": "node",
      "args": ["/absolute/path/to/etoro-agent/dist/index.js"],
      "env": {
        "ETORO_PUBLIC_KEY": "your-public-key",
        "ETORO_PRIVATE_KEY": "your-private-key",
        "ETORO_ENVIRONMENT": "demo"
      }
    }
  }
}
```

### Windsurf

Edit `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "etoro": {
      "command": "node",
      "args": ["/absolute/path/to/etoro-agent/dist/index.js"],
      "env": {
        "ETORO_PUBLIC_KEY": "your-public-key",
        "ETORO_PRIVATE_KEY": "your-private-key",
        "ETORO_ENVIRONMENT": "demo"
      }
    }
  }
}
```

### Dual Environment (Demo + Real)

Configure two server instances to access both environments simultaneously. This works with any MCP client:

```json
{
  "mcpServers": {
    "etoro-demo": {
      "command": "node",
      "args": ["/absolute/path/to/etoro-agent/dist/index.js"],
      "env": {
        "ETORO_PUBLIC_KEY": "demo-public-key",
        "ETORO_PRIVATE_KEY": "demo-private-key",
        "ETORO_ENVIRONMENT": "demo"
      }
    },
    "etoro-real": {
      "command": "node",
      "args": ["/absolute/path/to/etoro-agent/dist/index.js"],
      "env": {
        "ETORO_PUBLIC_KEY": "real-public-key",
        "ETORO_PRIVATE_KEY": "real-private-key",
        "ETORO_ENVIRONMENT": "real"
      }
    }
  }
}
```

### Example MCP conversations

Once connected, you can ask your AI assistant things like:

- *"Search for Apple stock and show me the current price"*
- *"Buy $500 of Tesla with 1x leverage on my demo account"*
- *"Show my portfolio and calculate my total P&L"*
- *"Find the top popular investors this year with low risk scores"*
- *"Create a watchlist called 'Tech Leaders' and add AAPL, MSFT, GOOGL"*
- *"Show me 1-hour candles for Bitcoin over the last 24 hours"*
- *"Close my Tesla position"*
- *"Buy $200 of Apple if it drops to $150, with a stop loss at $140"*
- *"Move the stop loss on my Bitcoin position to $90,000"*

---

## MCP Tools Reference

| Tool | Description | Parameters |
|------|-------------|------------|
| `get_identity` | Get authenticated user's account info | — |
| `search_instruments` | Search instruments by symbol or name | `query`, `filterBy` (symbol/name), `page`, `pageSize` |
| `get_instruments` | Get instrument metadata by ID | `instrumentIds` (comma-separated) |
| `get_rates` | Get current prices or closing prices | `instrumentIds`, `type` (current/closing_price), `includeNames` (opt-in) |
| `get_candles` | Get OHLC candle data | `instrumentId`, `interval`, `count`, `direction` |
| `get_reference_data` | Get instrument types, exchanges, or industries | `type`, `ids` (optional filter) |
| `get_market_status` | Check if instruments are currently tradeable | `symbols` (comma-separated, e.g. "AAPL,BTC") |
| `open_order` | Place an order to open a position (v2 orders API) | `transaction` (buy/sellShort), `instrumentId` or `symbol`, `amount` or `units`, `leverage`, `orderType` (mkt/mit/limitIOC), `triggerRate`, `limitRate`, `stopLossRate`, `takeProfitRate`, `stopLossType` (fixed/trailing), `settlementType` |
| `close_position` | Close an open position | `positionId`, `instrumentId` (auto-looked-up if omitted), `unitsToDeduct` (optional partial close) |
| `manage_order` | Cancel orders or modify SL/TP | `action` (cancel_order/cancel_close_order/update_position), `orderId`, `positionId`, `stopLossRate`, `takeProfitRate`, `stopLossType`, `clearStopLoss`, `clearTakeProfit` |
| `get_portfolio` | View positions, P&L, or order status | `view` (positions/pnl/order), `orderId` or `referenceId` |
| `get_trade_history` | Get closed trade history | `minDate` (YYYY-MM-DD), `page`, `pageSize` |
| `search_people` | Search/discover traders | `action` (search/lookup), `period`, filters |
| `get_user_info` | Get user portfolio, gain, trade info | `view` (portfolio/tradeinfo/gain/daily_gain/copiers), `username` |
| `manage_watchlists` | Full watchlist CRUD | `action` (list/get/create/delete/rename/add_items/remove_items/...), params per action |
| `get_discovery` | Curated lists or recommendations | `type` (curated_lists/recommendations), `count` |
| `manage_agent_portfolios` | Agent portfolio CRUD + tokens | `action` (list/list_scopes/create/delete/create_token/revoke_token/update_token), `agentPortfolioName`, `investmentAmountInUsd`, `userTokenName`, `scopeNames`, `ipsWhitelist`, `expiresAt` |

> **Removed:** `get_feeds` and `create_post` — eToro removed the social feed endpoints from the Public API.

---

## Demo vs Real

eToro API keys are **environment-specific** — you choose Demo or Real when generating keys. The server uses different API paths based on your configured environment:

| Category | Demo Path | Real Path |
|----------|-----------|-----------|
| Open / cancel orders (v2) | `/api/v2/trading/execution/demo/orders` | `/api/v2/trading/execution/orders` |
| Order lookup (v2) | `/api/v2/trading/info/demo/orders:lookup` | `/api/v2/trading/info/orders:lookup` |
| Modify SL/TP (v2) | `/api/v2/trading/demo/positions/{id}` | `/api/v2/trading/positions/{id}` |
| Close position (v1) | `/api/v1/trading/execution/demo/market-close-orders/...` | `/api/v1/trading/execution/market-close-orders/...` |
| Portfolio | `/api/v1/trading/info/demo/portfolio` | `/api/v1/trading/info/portfolio` |
| P&L | `/api/v1/trading/info/demo/pnl` | `/api/v1/trading/info/real/pnl` |
| Trade history | `/api/v1/trading/info/trade/demo/history` | `/api/v1/trading/info/trade/history` |

Market data, social, watchlists, discovery, and agent portfolio endpoints are **shared** — they work the same regardless of environment.

If there's a key/environment mismatch (e.g., a demo key with `--environment real`), the eToro API returns an authentication error. The server never blocks requests — it routes to the configured paths and passes through whatever eToro returns.

## Rate Limits

The eToro API enforces rate limits on a **rolling 1-minute window**:

| Limit | Operations |
|-------|-----------|
| **60 req/min** | GET — market data, portfolio queries, social, watchlist reads |
| **20 req/min** | Write — trade execution, watchlist mutations |

The client proactively tracks request timestamps and waits when a bucket is full. If the server still returns HTTP 429, it retries with exponential backoff (max 3 retries).

Reference data (instrument types, exchanges, industries) is cached for 24 hours to conserve rate limit quota.

## Error Handling

### CLI errors

Errors are written to stderr as JSON with a non-zero exit code:

```json
{
  "error": "HTTP 401: Unauthorized",
  "statusCode": 401,
  "errorCode": "Unauthorized",
  "body": {
    "errorCode": "Unauthorized",
    "errorMessage": "Unauthorized"
  }
}
```

### MCP errors

MCP tool handlers never throw. On failure, they return `{ isError: true, content: [{ type: "text", text: "error message" }] }`, allowing the AI assistant to handle the error gracefully.

### Common errors

| Status | Meaning | Resolution |
|--------|---------|------------|
| 401 | Invalid or expired keys | Check the public and private keys are not swapped and were copied in full (use the copy icon); regenerate in eToro Settings if needed |
| 403 | Insufficient permissions or feature not enabled | Ensure the key has Read+Write for trading; some features (e.g. agent portfolios) must be enabled on your account |
| 429 | Rate limit exceeded | Wait and retry (automatic) |
| 400 | Invalid request parameters | Check parameter values and types |

## Development

```bash
npm run build          # Compile TypeScript (MCP + CLI)
npm run dev            # Run MCP server with hot-reload
npm run cli            # Run CLI with hot-reload (tsx)
npm test               # Run unit tests
npm run test:watch     # Run tests in watch mode
npm run test:coverage  # Run tests with coverage report
npm run test:integration  # Run integration tests (requires .env)
npm run lint           # Run ESLint
```

Run a single test file:

```bash
npx vitest run tests/unit/utils/cache.test.ts
```

### Integration tests

Copy `.env.example` to `.env`, fill in your **demo** public and private keys, and run (the trading tests open and close a small $50 BTC position and place/cancel a pending order on your demo account):

```bash
cp .env.example .env
# Edit .env with your keys
npm run test:integration
```

## License

[MIT](LICENSE)
