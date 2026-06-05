// runtime configuration (env-driven)
export const CONFIG = {
  databaseUrl: process.env.DATABASE_URL ?? undefined,
  jwtJwksUri: process.env.JWT_JWKS_URI ?? undefined,
  logLevel: process.env.LOG_LEVEL ?? "info",
  enableCandidates: false,
} as const;

export const RUNTIME_CONFIG = {
  /** Idempotency-Key dedup TTL in seconds. Source: cross_cutting.idempotency.dedup_window. */
  idempotencyTtlS: Number(process.env.IDEMPOTENCY_TTL_S || 86400),
  /** Per-key requests-per-second cap. Source: cross_cutting.rate_limiting.default.rps. */
  rateLimitRps: Number(process.env.RATE_LIMIT_RPS || 20),
  /** Optional per-tenant requests-per-second cap; 0 keeps tenant quota enforcement disabled. */
  tenantRateLimitRps: Number(process.env.TENANT_RATE_LIMIT_RPS || 0),
} as const;

export function tenantExternalReasoningMonthlySpendLimitCents(): number {
  return Number(process.env.TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS || 0);
}
