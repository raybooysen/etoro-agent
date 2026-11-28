import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { EtoroClient } from "../client.js";
import type { PathResolver } from "../utils/path-resolver.js";
import { jsonContent, errorContent } from "../utils/formatters.js";
import {
  OrderInputSchema,
  OrderTypeSchema,
  SettlementTypeSchema,
  StopLossTypeSchema,
  TransactionSchema,
  UpdatePositionSchema,
  formatIssues,
  type ClosePosition,
  type OrderRequest,
  type UpdatePosition,
} from "../types/api.js";

type BuildResult<T> = { ok: true; body: T } | { ok: false; error: string };

/** Look up InstrumentID for a position from the portfolio response. */
export function lookupInstrumentId(portfolio: unknown, positionId: number): number | undefined {
  if (typeof portfolio !== "object" || portfolio === null) return undefined;
  const obj = portfolio as Record<string, unknown>;

  // API returns { clientPortfolio: { positions: [...] } } — unwrap if needed
  const clientPortfolio = (obj.clientPortfolio ?? obj.ClientPortfolio) as Record<string, unknown> | undefined;
  const source = clientPortfolio ?? obj;

  let positions: unknown[];
  if (Array.isArray(portfolio)) {
    positions = portfolio;
  } else if (Array.isArray((source as Record<string, unknown>).positions)) {
    positions = (source as Record<string, unknown>).positions as unknown[];
  } else if (Array.isArray((source as Record<string, unknown>).Positions)) {
    positions = (source as Record<string, unknown>).Positions as unknown[];
  } else {
    return undefined;
  }

  for (const pos of positions) {
    if (typeof pos !== "object" || pos === null) continue;
    const p = pos as Record<string, unknown>;
    const pid = p.positionID ?? p.PositionID ?? p.positionId;
    if (Number(pid) === positionId) {
      const iid = p.instrumentID ?? p.InstrumentID ?? p.instrumentId;
      return iid !== undefined ? Number(iid) : undefined;
    }
  }
  return undefined;
}

/** Drop keys whose value is undefined so they are not sent to the API. */
function compact<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

/**
 * Validate order input and build the v2 unified order request body.
 * Shared by the `open_order` MCP tool and the `trade open` CLI command.
 */
export function buildOrderRequest(input: Record<string, unknown>): BuildResult<OrderRequest> {
  const parsed = OrderInputSchema.safeParse(compact(input));
  if (!parsed.success) return { ok: false, error: formatIssues(parsed.error) };
  return { ok: true, body: { action: "open", ...compact(parsed.data) } };
}

/** Validate and build the v2 position update (SL/TP) request body. */
export function buildUpdatePositionRequest(input: Record<string, unknown>): BuildResult<UpdatePosition> {
  const parsed = UpdatePositionSchema.safeParse(compact(input));
  if (!parsed.success) return { ok: false, error: formatIssues(parsed.error) };
  return { ok: true, body: compact(parsed.data) };
}

/** Build the v1 close-position body (PascalCase, `InstrumentId`). */
export function buildClosePositionBody(instrumentId: number, unitsToDeduct?: number): ClosePosition {
  const body: ClosePosition = { InstrumentId: instrumentId };
  if (unitsToDeduct !== undefined) body.UnitsToDeduct = unitsToDeduct;
  return body;
}

/** Shared MCP parameter shape for opening an order (mirrors the v2 API field names). */
const openOrderParams = {
  transaction: TransactionSchema.describe("'buy' opens a long position, 'sellShort' opens a short position"),
  instrumentId: z.number().int().positive().optional().describe("Instrument ID (provide exactly one of instrumentId or symbol)"),
  symbol: z.string().optional().describe("Ticker symbol, e.g. 'AAPL' (provide exactly one of instrumentId or symbol)"),
  amount: z.number().positive().optional().describe("Cash amount in USD (provide exactly one of amount or units)"),
  units: z.number().positive().optional().describe("Number of units (provide exactly one of amount or units)"),
  leverage: z.number().int().min(1).optional().describe("Leverage multiplier (default 1). >1 requires stopLossRate"),
  orderType: OrderTypeSchema.optional().describe("'mkt' market (default), 'mit' market-if-touched (pending order at triggerRate — replaces limit orders), 'limitIOC' immediate-or-cancel at limitRate"),
  triggerRate: z.number().positive().optional().describe("Trigger price — required for 'mit', not allowed otherwise"),
  limitRate: z.number().positive().optional().describe("Limit price — required for 'limitIOC', not allowed otherwise"),
  stopLossRate: z.number().min(0).optional().describe("Stop loss rate. Required when leverage > 1, for sellShort, or trailing stops"),
  takeProfitRate: z.number().min(0).optional().describe("Take profit rate"),
  stopLossType: StopLossTypeSchema.optional().describe("'fixed' (default) or 'trailing'"),
  settlementType: SettlementTypeSchema.optional().describe("Optional settlement type: cfd, real, realFutures, marginTrade"),
};

export function registerTradingTools(
  server: McpServer,
  client: EtoroClient,
  paths: PathResolver,
): void {
  server.tool(
    "open_order",
    "Place an order to open a position (market, market-if-touched, or limit IOC). " +
      "A success response means the order was accepted, not executed — check it with get_portfolio view 'order' " +
      "(a new order can take a few seconds to become visible to the lookup; retry on 'not found').",
    openOrderParams,
    async (args) => {
      try {
        const built = buildOrderRequest(args);
        if (!built.ok) return errorContent(`Invalid order: ${built.error}`);
        const result = await client.post(paths.orders(), built.body);
        return jsonContent(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorContent(`Failed to open order: ${message}`);
      }
    },
  );

  server.tool(
    "close_position",
    "Close an open trading position (fully or partially) at market rate",
    {
      positionId: z.number().int().positive().describe("Position ID to close"),
      instrumentId: z.number().int().positive().optional().describe("Instrument ID (looked up from the portfolio if omitted)"),
      unitsToDeduct: z.number().positive().optional().describe("Partial close: number of units to close (omit to close fully)"),
    },
    async ({ positionId, instrumentId, unitsToDeduct }) => {
      try {
        let resolvedInstrumentId = instrumentId;

        // Auto-lookup instrument ID from portfolio if not provided
        if (resolvedInstrumentId === undefined) {
          const portfolio = await client.get<unknown>(paths.portfolio());
          resolvedInstrumentId = lookupInstrumentId(portfolio, positionId);
          if (resolvedInstrumentId === undefined) {
            return errorContent(`Could not find position ${positionId} in portfolio. Provide instrumentId explicitly.`);
          }
        }

        const result = await client.post(
          paths.trading(`market-close-orders/positions/${positionId}`),
          buildClosePositionBody(resolvedInstrumentId, unitsToDeduct),
        );
        return jsonContent(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorContent(`Failed to close position: ${message}`);
      }
    },
  );

  server.tool(
    "manage_order",
    "Manage orders and positions: cancel a pending open order, cancel a pending close order, " +
      "or update stop-loss/take-profit on an open position",
    {
      action: z.enum([
        "cancel_order",
        "cancel_close_order",
        "update_position",
      ]).describe("Action to perform"),
      orderId: z.number().int().positive().optional().describe("Order ID (required for cancel actions)"),
      positionId: z.number().int().positive().optional().describe("Position ID (required for update_position)"),
      stopLossRate: z.number().min(0).optional().describe("New stop loss rate (update_position)"),
      takeProfitRate: z.number().min(0).optional().describe("New take profit rate (update_position)"),
      stopLossType: StopLossTypeSchema.optional().describe("'fixed' or 'trailing' (update_position)"),
      clearStopLoss: z.boolean().optional().describe("Remove the stop loss (update_position)"),
      clearTakeProfit: z.boolean().optional().describe("Remove the take profit (update_position)"),
    },
    async (args) => {
      try {
        const { action, orderId, positionId, ...update } = args;

        switch (action) {
          case "cancel_order": {
            if (orderId === undefined) return errorContent("orderId is required for cancel_order");
            const result = await client.delete(paths.orders(orderId));
            return jsonContent(result);
          }
          case "cancel_close_order": {
            if (orderId === undefined) return errorContent("orderId is required for cancel_close_order");
            const result = await client.delete(paths.trading(`market-close-orders/${orderId}`));
            return jsonContent(result);
          }
          case "update_position": {
            if (positionId === undefined) return errorContent("positionId is required for update_position");
            const built = buildUpdatePositionRequest(update);
            if (!built.ok) return errorContent(`Invalid update: ${built.error}`);
            const result = await client.patch(paths.position(positionId), built.body);
            return jsonContent(result);
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorContent(`Failed to manage order: ${message}`);
      }
    },
  );
}
