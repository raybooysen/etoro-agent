import { z } from "zod";

export const EnvironmentSchema = z.enum(["demo", "real"]);
export type Environment = z.infer<typeof EnvironmentSchema>;

/**
 * eToro issues two credentials per key (Settings > Trading > API Key Management):
 * - public key  -> sent as the `x-api-key` header
 * - private key -> sent as the `x-user-key` header
 */
export const ConfigSchema = z.object({
  publicKey: z.string().min(1, "ETORO_PUBLIC_KEY is required"),
  privateKey: z.string().min(1, "ETORO_PRIVATE_KEY is required"),
  environment: EnvironmentSchema.default("demo"),
});

export type EtoroConfig = z.infer<typeof ConfigSchema>;
