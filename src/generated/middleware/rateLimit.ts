// rate limit middleware (production profile, G5).
import type { FastifyRequest, FastifyReply } from "fastify";
import { Errors } from "../../application/errors/factories.js";
import { RUNTIME_CONFIG } from "../config.js";

interface Bucket { tokens: number; lastRefillMs: number }
const BUCKETS = new Map<string, Bucket>();
const BUCKET_IDLE_MS = 10 * 60 * 1000;
// Sweep cadence is half the idle TTL so the worst-case retention of an idle
// bucket is bounded by 1.5×BUCKET_IDLE_MS instead of 2× (which would happen
// if the sweep interval equaled the idle threshold).
const BUCKET_SWEEP_INTERVAL_MS = BUCKET_IDLE_MS / 2;
let NEXT_BUCKET_SWEEP_MS = Number.POSITIVE_INFINITY;

/** Test-only reset hook so unit tests aren't entangled with prior calls. */
export function __resetRateLimit(): void {
  BUCKETS.clear();
  NEXT_BUCKET_SWEEP_MS = Number.POSITIVE_INFINITY;
}
export function __bucketCount(): number { return BUCKETS.size; }

function bucketKey(req: FastifyRequest): string {
  const auth = (req as { auth?: { subject?: string } }).auth;
  if (auth && typeof auth.subject === "string" && auth.subject.length > 0) return "sub:" + auth.subject;
  const ip = (req as { ip?: string }).ip;
  return "ip:" + (typeof ip === "string" && ip.length > 0 ? ip : "unknown");
}

export function quotaKeys(req: FastifyRequest): string[] {
  const keys = [bucketKey(req)];
  const tenantId =
    (req as { tenant?: { tenantId?: unknown } }).tenant?.tenantId ??
    (req as { auth?: { tenantId?: unknown } }).auth?.tenantId;
  if (typeof tenantId === "string" && tenantId.length > 0) keys.push("tenant:" + tenantId);
  return Array.from(new Set(keys));
}

/**
 * Pure helper, exported so tests can drive the algorithm without a Fastify
 * request object. Returns { allowed, retryAfterS } for the given key.
 */
export function consumeToken(key: string, rps: number, nowMs: number): { allowed: boolean; retryAfterS: number } {
  if (rps <= 0) return { allowed: true, retryAfterS: 0 };
  if (nowMs >= NEXT_BUCKET_SWEEP_MS) {
    for (const [staleKey, bucket] of BUCKETS) {
      if (nowMs - bucket.lastRefillMs > BUCKET_IDLE_MS) BUCKETS.delete(staleKey);
    }
    NEXT_BUCKET_SWEEP_MS = BUCKETS.size === 0
      ? Number.POSITIVE_INFINITY
      : nowMs + BUCKET_SWEEP_INTERVAL_MS;
  }
  const cap = rps;
  const refillPerMs = rps / 1000;
  const b = BUCKETS.get(key);
  if (!b) {
    BUCKETS.set(key, { tokens: cap - 1, lastRefillMs: nowMs });
    if (NEXT_BUCKET_SWEEP_MS === Number.POSITIVE_INFINITY) {
      NEXT_BUCKET_SWEEP_MS = nowMs + BUCKET_SWEEP_INTERVAL_MS;
    }
    return { allowed: true, retryAfterS: 0 };
  }
  const elapsed = Math.max(0, nowMs - b.lastRefillMs);
  b.tokens = Math.min(cap, b.tokens + elapsed * refillPerMs);
  b.lastRefillMs = nowMs;
  if (b.tokens >= 1) {
    b.tokens -= 1;
    return { allowed: true, retryAfterS: 0 };
  }
  // ceil so callers wait at least until they could afford a full token.
  const needed = 1 - b.tokens;
  const retryMs = Math.ceil(needed / refillPerMs);
  return { allowed: false, retryAfterS: Math.max(1, Math.ceil(retryMs / 1000)) };
}

export function rateLimit(req: FastifyRequest, reply: FastifyReply): void {
  const now = Date.now();
  for (const key of quotaKeys(req)) {
    const isTenantKey = key.startsWith("tenant:");
    const rps = isTenantKey ? RUNTIME_CONFIG.tenantRateLimitRps : RUNTIME_CONFIG.rateLimitRps;
    const result = consumeToken(key, rps, now);
    if (!result.allowed) {
      reply.header("Retry-After", String(result.retryAfterS));
      throw Errors.rateLimited(
        isTenantKey ? "rate limit exceeded for tenant" : "rate limit exceeded for principal",
        result.retryAfterS,
      );
    }
  }
}
