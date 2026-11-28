import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { EtoroClient } from "../client.js";
import type { PathResolver } from "../utils/path-resolver.js";
import { jsonContent, errorContent } from "../utils/formatters.js";
import {
  CreateAgentPortfolioSchema,
  CreateUserTokenSchema,
  UpdateUserTokenSchema,
  formatIssues,
} from "../types/api.js";

export type AgentPortfolioAction =
  | "list"
  | "list_scopes"
  | "create"
  | "delete"
  | "create_token"
  | "revoke_token"
  | "update_token";

export interface AgentPortfolioArgs {
  action: AgentPortfolioAction;
  agentPortfolioId?: string;
  userTokenId?: string;
  agentPortfolioName?: string;
  agentPortfolioDescription?: string;
  investmentAmountInUsd?: number;
  userTokenName?: string;
  scopeNames?: string[];
  ipsWhitelist?: string[];
  expiresAt?: string;
}

function compact<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

/**
 * Execute an agent-portfolio action. Shared by the MCP tool and the CLI.
 * Throws on validation errors (with a readable message) and API errors.
 */
export async function runAgentPortfolioAction(
  client: EtoroClient,
  paths: PathResolver,
  args: AgentPortfolioArgs,
): Promise<unknown> {
  const tokenFields = {
    userTokenName: args.userTokenName,
    scopeNames: args.scopeNames,
    ipsWhitelist: args.ipsWhitelist,
    expiresAt: args.expiresAt,
  };

  switch (args.action) {
    case "list":
      return client.get(paths.agentPortfolios());

    case "list_scopes":
      return client.get(paths.agentPortfoliosV2("user-tokens/scopes"));

    case "create": {
      const parsed = CreateAgentPortfolioSchema.safeParse(compact({
        investmentAmountInUsd: args.investmentAmountInUsd,
        agentPortfolioName: args.agentPortfolioName,
        agentPortfolioDescription: args.agentPortfolioDescription,
        ...tokenFields,
      }));
      if (!parsed.success) throw new Error(`Invalid create request: ${formatIssues(parsed.error)}`);
      return client.post(paths.agentPortfoliosV2(), parsed.data);
    }

    case "delete":
      if (!args.agentPortfolioId) throw new Error("agentPortfolioId is required");
      return client.delete(paths.agentPortfolios(args.agentPortfolioId));

    case "create_token": {
      if (!args.agentPortfolioId) throw new Error("agentPortfolioId is required");
      const parsed = CreateUserTokenSchema.safeParse(compact(tokenFields));
      if (!parsed.success) throw new Error(`Invalid token request: ${formatIssues(parsed.error)}`);
      return client.post(paths.agentPortfoliosV2(`${args.agentPortfolioId}/user-tokens`), parsed.data);
    }

    case "revoke_token":
      if (!args.agentPortfolioId || !args.userTokenId) {
        throw new Error("agentPortfolioId and userTokenId are required");
      }
      return client.delete(
        paths.agentPortfolios(`${args.agentPortfolioId}/user-tokens/${args.userTokenId}`),
      );

    case "update_token": {
      if (!args.agentPortfolioId || !args.userTokenId) {
        throw new Error("agentPortfolioId and userTokenId are required");
      }
      const parsed = UpdateUserTokenSchema.safeParse(compact({
        scopeNames: args.scopeNames,
        ipsWhitelist: args.ipsWhitelist,
        expiresAt: args.expiresAt,
      }));
      if (!parsed.success) throw new Error(`Invalid token update: ${formatIssues(parsed.error)}`);
      return client.patch(
        paths.agentPortfoliosV2(`${args.agentPortfolioId}/user-tokens/${args.userTokenId}`),
        parsed.data,
      );
    }
  }
}

export function registerAgentPortfolioTools(
  server: McpServer,
  client: EtoroClient,
  paths: PathResolver,
): void {
  server.tool(
    "manage_agent_portfolios",
    "Manage agent portfolios: list, list available token scopes, create, delete, and manage user tokens. " +
      "Note: create deducts investmentAmountInUsd from YOUR account balance to copy-trade the agent portfolio.",
    {
      action: z.enum([
        "list", "list_scopes", "create", "delete",
        "create_token", "revoke_token", "update_token",
      ]).describe("Action to perform"),
      agentPortfolioId: z.string().optional().describe("Agent portfolio UUID (required for delete/token operations)"),
      userTokenId: z.string().optional().describe("User token UUID (required for revoke/update token)"),
      agentPortfolioName: z.string().optional().describe("Unique portfolio name, 6-10 characters (required for create)"),
      agentPortfolioDescription: z.string().optional().describe("Portfolio description (optional, for create)"),
      investmentAmountInUsd: z.number().positive().optional().describe("USD deducted from your balance to copy this portfolio (required for create)"),
      userTokenName: z.string().optional().describe("Name for the user token (required for create/create_token)"),
      scopeNames: z.array(z.string()).optional().describe("Scope names for the token, e.g. 'etoro-public:demo:read' (required for create/create_token; see list_scopes)"),
      ipsWhitelist: z.array(z.string()).optional().describe("Optional IPv4 allow-list for the token"),
      expiresAt: z.string().optional().describe("Optional token expiry (ISO 8601 UTC)"),
    },
    async (args) => {
      try {
        return jsonContent(await runAgentPortfolioAction(client, paths, args));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return errorContent(`Failed to manage agent portfolio: ${message}`);
      }
    },
  );
}
