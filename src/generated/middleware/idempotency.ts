// Idempotency-Key dedup (Postgres-backed).
// Persist3: durable across replicas and restarts. Uses the idempotency_keys
// table declared in db/schema.ts. Expired rows are cleaned lazily on read.
import type { FastifyRequest } from "fastify";
import { eq, and, gt } from "drizzle-orm";
import { db } from "../db.js";
import { idempotencyKeys } from "../db/schema.js";
import type { ErrorClass } from "../errors.js";
import { Errors } from "../../application/errors/factories.js";

export function readKey(req: FastifyRequest): string | undefined {
  const v = req.headers["idempotency-key"];
  return typeof v === "string" ? v : undefined;
}

export function principalScope(req: FastifyRequest): string {
  const auth = (req as { auth?: { subject?: string; apiKeyId?: string } }).auth;
  if (typeof auth?.subject === "string" && auth.subject.length > 0) return "subject:" + auth.subject;
  if (typeof auth?.apiKeyId === "string" && auth.apiKeyId.length > 0) return "api_key:" + auth.apiKeyId;
  return "anonymous";
}

/** Hash the request body for idempotency conflict detection.
 * CR18: canonical serialiser — sorts object keys (recursively), preserves
 * array order, formats numbers/strings deterministically. Two payloads
 * that differ only in object-key insertion order produce the same hash,
 * so a retry through a proxy that re-serialises the body doesn't trigger
 * a spurious dedup_conflict (409). Pre-fix this used JSON.stringify
 * directly, which is insertion-order-dependent. */
export function hashBody(body: unknown): string {
  return canonicalize(body ?? {});
}

function canonicalize(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "null";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") return JSON.stringify(v);
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (typeof v === "undefined") return '"__undefined__"';
  if (typeof v === "symbol") return JSON.stringify("__symbol__:" + String(v.description ?? ""));
  if (typeof v === "function") return JSON.stringify("__function__:" + (v.name || "anonymous"));
  if (Array.isArray(v)) {
    return "[" + v.map(canonicalize).join(",") + "]";
  }
  if (typeof v === "object") {
    const obj = v as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return (
      "{" +
      keys
        .map((k) => JSON.stringify(k) + ":" + canonicalize(obj[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify("__unsupported__:" + typeof v);
}

/**
 * CR10 (rc3 B-1): every idempotency operation is scoped by tenantId so
 * two tenants sharing an Idempotency-Key value never collide. Residual M-6
 * tightens that further to (tenantId, principalScope, key) so one caller
 * inside a tenant cannot replay another caller's cached outcome.
 */
export async function rememberOutcome(tenantId: string, principalScope: string, key: string, ttlS: number, body: unknown, status: number, bodyHash: string) {
  const expiresAt = new Date(Date.now() + ttlS * 1000);
  await db.insert(idempotencyKeys).values({ tenant_id: tenantId, principal_scope: principalScope, key, status, body, bodyHash, expiresAt }).onConflictDoNothing();
}

export async function previousOutcome(tenantId: string, principalScope: string, key: string): Promise<{ body: unknown; status: number; bodyHash: string } | undefined> {
  const rows = await db.select().from(idempotencyKeys).where(
    and(eq(idempotencyKeys.tenant_id, tenantId), eq(idempotencyKeys.principal_scope, principalScope), eq(idempotencyKeys.key, key), gt(idempotencyKeys.expiresAt, new Date())),
  ).limit(1);
  if (rows.length === 0) return undefined;
  const r = rows[0];
  return { body: r.body, status: r.status, bodyHash: r.bodyHash };
}

/**
 * Persist6: throw dedup_conflict (not validation_failed) when the same
 * idempotency key is replayed with a different request body.
 */
export function failOnConflict(seen: { bodyHash: string }, currentBodyHash: string, dedupClass: ErrorClass) {
  if (seen.bodyHash !== currentBodyHash) {
    if (dedupClass === "idempotency_conflict") {
      throw Errors.idempotencyConflict("idempotency key reused with a different request body");
    }
    throw Errors.internalError("unsupported idempotency conflict class: " + dedupClass);
  }
}
