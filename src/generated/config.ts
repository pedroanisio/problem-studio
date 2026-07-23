// runtime configuration (env-driven)
export const CONFIG = {
  databaseUrl: process.env.DATABASE_URL ?? undefined,
  // NOTE: no `jwtJwksUri` here. The JWKS URL the auth middleware actually reads
  // is `JWKS_URI` (SCHEME_VERIFIERS in middleware/auth.ts, plus buildApp.ts).
  // A `JWT_JWKS_URI` key was declared and loaded here but never read — removed
  // so `.env.example` cannot advertise a variable that configures nothing.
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

function nonNegativeIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

export function tenantExternalReasoningMonthlySpendLimitCents(): number {
  return Number(process.env.TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS || 0);
}

export function tenantBackupExpiryWindowDays(): number {
  return nonNegativeIntegerEnv("TENANT_BACKUP_EXPIRY_WINDOW_DAYS", 30);
}

export function tenantBackupRpoMinutes(): number {
  return nonNegativeIntegerEnv("TENANT_BACKUP_RPO_MINUTES", 15);
}

export function tenantBackupRtoMinutes(): number {
  return nonNegativeIntegerEnv("TENANT_BACKUP_RTO_MINUTES", 240);
}

export function tenantRestoreDrillIntervalDays(): number {
  return nonNegativeIntegerEnv("TENANT_RESTORE_DRILL_INTERVAL_DAYS", 90);
}
