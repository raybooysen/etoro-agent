export type Environment = "demo" | "real";

const V1 = "/api/v1";
const V2 = "/api/v2";

export interface PathResolver {
  /** v1 trading execution (still used for closing positions / cancelling close orders). */
  trading(subpath: string): string;
  /** v2 unified order endpoint: POST to open, DELETE /{orderId} to cancel. */
  orders(orderId?: string | number): string;
  /** v2 order lookup (query by orderId or referenceId). */
  orderLookup(): string;
  /** v2 position update (stop-loss / take-profit). */
  position(positionId: string | number): string;
  portfolio(): string;
  pnl(): string;
  tradeHistory(): string;
  marketData(subpath: string): string;
  social(subpath: string): string;
  watchlists(subpath?: string): string;
  identity(): string;
  discovery(subpath: string): string;
  piData(subpath: string): string;
  /** v1 agent portfolios (list, delete, revoke token). */
  agentPortfolios(subpath?: string): string;
  /** v2 agent portfolios (create, create/update token, scopes). */
  agentPortfoliosV2(subpath?: string): string;
}

export function createPathResolver(env: Environment): PathResolver {
  const demo = env === "demo";

  return {
    trading(subpath: string): string {
      // demo = /api/v1/trading/execution/demo/{subpath}
      // real  = /api/v1/trading/execution/{subpath}
      return demo
        ? `${V1}/trading/execution/demo/${subpath}`
        : `${V1}/trading/execution/${subpath}`;
    },

    orders(orderId?: string | number): string {
      // demo = /api/v2/trading/execution/demo/orders[/{orderId}]
      // real  = /api/v2/trading/execution/orders[/{orderId}]
      const base = demo
        ? `${V2}/trading/execution/demo/orders`
        : `${V2}/trading/execution/orders`;
      return orderId === undefined ? base : `${base}/${orderId}`;
    },

    orderLookup(): string {
      // demo = /api/v2/trading/info/demo/orders:lookup
      // real  = /api/v2/trading/info/orders:lookup
      return demo
        ? `${V2}/trading/info/demo/orders:lookup`
        : `${V2}/trading/info/orders:lookup`;
    },

    position(positionId: string | number): string {
      // demo = /api/v2/trading/demo/positions/{positionId}
      // real  = /api/v2/trading/positions/{positionId}
      return demo
        ? `${V2}/trading/demo/positions/${positionId}`
        : `${V2}/trading/positions/${positionId}`;
    },

    portfolio(): string {
      // demo = /api/v1/trading/info/demo/portfolio
      // real  = /api/v1/trading/info/portfolio (NO "real" segment)
      return demo
        ? `${V1}/trading/info/demo/portfolio`
        : `${V1}/trading/info/portfolio`;
    },

    pnl(): string {
      // demo = /api/v1/trading/info/demo/pnl
      // real  = /api/v1/trading/info/real/pnl
      return demo
        ? `${V1}/trading/info/demo/pnl`
        : `${V1}/trading/info/real/pnl`;
    },

    tradeHistory(): string {
      // demo = /api/v1/trading/info/trade/demo/history
      // real  = /api/v1/trading/info/trade/history
      return demo
        ? `${V1}/trading/info/trade/demo/history`
        : `${V1}/trading/info/trade/history`;
    },

    marketData(subpath: string): string {
      return `${V1}/market-data/${subpath}`;
    },

    social(subpath: string): string {
      return `${V1}/user-info/${subpath}`;
    },

    watchlists(subpath?: string): string {
      return subpath ? `${V1}/watchlists/${subpath}` : `${V1}/watchlists`;
    },

    identity(): string {
      return `${V1}/me`;
    },

    discovery(subpath: string): string {
      return `${V1}/${subpath}`;
    },

    piData(subpath: string): string {
      return `${V1}/pi-data/${subpath}`;
    },

    agentPortfolios(subpath?: string): string {
      return subpath
        ? `${V1}/agent-portfolios/${subpath}`
        : `${V1}/agent-portfolios`;
    },

    agentPortfoliosV2(subpath?: string): string {
      return subpath
        ? `${V2}/agent-portfolios/${subpath}`
        : `${V2}/agent-portfolios`;
    },
  };
}
