import { z } from "zod";

// ---------------------------------------------------------------------------
// v2 unified order — POST /api/v2/trading/execution/[demo/]orders
// Request body is camelCase. Only `action: "open"` is currently supported.
// ---------------------------------------------------------------------------

export const TransactionSchema = z.enum(["buy", "sellShort"]);
export const OrderTypeSchema = z.enum(["mkt", "mit", "limitIOC"]);
export const StopLossTypeSchema = z.enum(["fixed", "trailing"]);
export const SettlementTypeSchema = z.enum(["cfd", "real", "realFutures", "marginTrade"]);

/** User-facing order input (everything except the fixed `action` field). */
export const OrderInputSchema = z
  .object({
    transaction: TransactionSchema,
    instrumentId: z.number().int().positive().optional(),
    symbol: z.string().min(1).optional(),
    amount: z.number().positive().optional(),
    units: z.number().positive().optional(),
    leverage: z.number().int().min(1).optional(),
    orderType: OrderTypeSchema.optional(),
    triggerRate: z.number().positive().optional(),
    limitRate: z.number().positive().optional(),
    stopLossRate: z.number().min(0).optional(),
    takeProfitRate: z.number().min(0).optional(),
    stopLossType: StopLossTypeSchema.optional(),
    settlementType: SettlementTypeSchema.optional(),
  })
  .superRefine((o, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });

    if ((o.instrumentId === undefined) === (o.symbol === undefined)) {
      issue("Provide exactly one of instrumentId or symbol");
    }
    if ((o.amount === undefined) === (o.units === undefined)) {
      issue("Provide exactly one of amount or units");
    }

    const orderType = o.orderType ?? "mkt";
    if (orderType === "mit" && o.triggerRate === undefined) {
      issue("triggerRate is required when orderType is 'mit'");
    }
    if (orderType !== "mit" && o.triggerRate !== undefined) {
      issue("triggerRate is only allowed when orderType is 'mit'");
    }
    if (orderType === "limitIOC" && o.limitRate === undefined) {
      issue("limitRate is required when orderType is 'limitIOC'");
    }
    if (orderType !== "limitIOC" && o.limitRate !== undefined) {
      issue("limitRate is only allowed when orderType is 'limitIOC'");
    }

    if (o.stopLossRate === undefined) {
      if ((o.leverage ?? 1) > 1) issue("stopLossRate is required when leverage is greater than 1");
      if (o.transaction === "sellShort") issue("stopLossRate is required for sellShort");
      if (o.stopLossType === "trailing") issue("stopLossRate is required when stopLossType is 'trailing'");
    }
  });

export type OrderInput = z.infer<typeof OrderInputSchema>;

export type OrderRequest = OrderInput & { action: "open" };

// ---------------------------------------------------------------------------
// v2 position update — PATCH /api/v2/trading/[demo/]positions/{positionId}
// ---------------------------------------------------------------------------

export const UpdatePositionSchema = z
  .object({
    stopLossRate: z.number().min(0).optional(),
    takeProfitRate: z.number().min(0).optional(),
    stopLossType: StopLossTypeSchema.optional(),
    clearStopLoss: z.boolean().optional(),
    clearTakeProfit: z.boolean().optional(),
  })
  .superRefine((o, ctx) => {
    if (Object.values(o).every((v) => v === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one of stopLossRate, takeProfitRate, stopLossType, clearStopLoss, clearTakeProfit",
      });
    }
    if (o.clearStopLoss && o.stopLossRate !== undefined) {
      ctx.addIssue({ code: "custom", message: "Cannot set stopLossRate and clearStopLoss together" });
    }
    if (o.clearTakeProfit && o.takeProfitRate !== undefined) {
      ctx.addIssue({ code: "custom", message: "Cannot set takeProfitRate and clearTakeProfit together" });
    }
  });

export type UpdatePosition = z.infer<typeof UpdatePositionSchema>;

// ---------------------------------------------------------------------------
// v1 close position — POST /api/v1/trading/execution/[demo/]market-close-orders/positions/{id}
// Body is PascalCase; note `InstrumentId` (lowercase "d").
// ---------------------------------------------------------------------------

export const ClosePositionSchema = z.object({
  InstrumentId: z.number().int().positive(),
  UnitsToDeduct: z.number().positive().optional(),
});

export type ClosePosition = z.infer<typeof ClosePositionSchema>;

// ---------------------------------------------------------------------------
// Watchlists
// ---------------------------------------------------------------------------

export const WatchlistItemSchema = z.object({
  itemId: z.number().int().positive(),
  itemType: z.string().min(1),
  itemRank: z.number().int().optional(),
});

export type WatchlistItem = z.infer<typeof WatchlistItemSchema>;

// ---------------------------------------------------------------------------
// v2 agent portfolios — /api/v2/agent-portfolios
// ---------------------------------------------------------------------------

export const CreateAgentPortfolioSchema = z.object({
  investmentAmountInUsd: z.number().positive(),
  agentPortfolioName: z.string().min(6).max(10),
  agentPortfolioDescription: z.string().optional(),
  userTokenName: z.string().min(1),
  scopeNames: z.array(z.string().min(1)).min(1),
  ipsWhitelist: z.array(z.string()).optional(),
  expiresAt: z.string().optional(),
});

export type CreateAgentPortfolio = z.infer<typeof CreateAgentPortfolioSchema>;

export const CreateUserTokenSchema = z.object({
  userTokenName: z.string().min(1),
  scopeNames: z.array(z.string().min(1)).min(1),
  ipsWhitelist: z.array(z.string()).optional(),
  expiresAt: z.string().optional(),
});

export type CreateUserToken = z.infer<typeof CreateUserTokenSchema>;

export const UpdateUserTokenSchema = z
  .object({
    scopeNames: z.array(z.string().min(1)).optional(),
    ipsWhitelist: z.array(z.string()).optional(),
    expiresAt: z.string().optional(),
  })
  .refine((o) => Object.values(o).some((v) => v !== undefined), {
    message: "Provide at least one of scopeNames, ipsWhitelist, expiresAt",
  });

export type UpdateUserToken = z.infer<typeof UpdateUserTokenSchema>;

/** Format Zod issues as a single readable line. */
export function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
}
