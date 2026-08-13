// Shared plumbing for hand-written (non-CRUD) routes. Before this module the
// same four helpers were pasted into every route file (rolesInclude existed in
// seven copies); an auth-preamble change had to be found by grep. One import
// replaces the block:
//
//   import { ANY, READ_ROLES, WRITE_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";
//
import { getTableColumns } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { FastifyReply, FastifyRequest } from "fastify";

import { APPLICATION_AUTH_SCHEMES, authenticate } from "../generated/middleware/auth.js";
import { rateLimit } from "../generated/middleware/rateLimit.js";
import { attachTenant } from "../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../generated/middleware/rbac.js";

/** Escape hatch for drizzle's builder-type friction in hand-written queries. */
export const ANY = (x: unknown) => x as any;

/**
 * Keys of a table's string-mode pg `numeric` columns (drizzle `PgNumeric`).
 * node-postgres returns those values as strings; the published contract types
 * them as number (CONTENT-03), so serializeRow coerces exactly these keys —
 * membership is decided by column metadata, never by value shape.
 */
export function numericKeysOf(table: PgTable): Set<string> {
  return new Set(
    Object.entries(getTableColumns(table))
      .filter(([, column]) => (column as { columnType?: string }).columnType === "PgNumeric")
      .map(([key]) => key),
  );
}

/**
 * The one row→response mapper (CRUD factory + hand-written routes): NULL
 * columns are omitted (optional fields are absent-when-unset, feedback F1),
 * dates become ISO strings, and numeric-column strings become JSON numbers
 * (CONTENT-03). An unparseable value in a numeric column passes through
 * unchanged — a visible wrong type beats a fabricated NaN.
 */
export function serializeRow(
  row: Record<string, unknown>,
  numericKeys?: ReadonlySet<string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null) continue;
    if (v instanceof Date) {
      out[k] = v.toISOString();
      continue;
    }
    if (numericKeys?.has(k) && typeof v === "string") {
      const n = Number(v);
      out[k] = Number.isNaN(n) ? v : n;
      continue;
    }
    out[k] = v;
  }
  return out;
}

export const READ_ROLES = ["viewer", "researcher", "admin"];
export const WRITE_ROLES = ["researcher", "admin"];

export function rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

/**
 * Declare an auth policy + role predicate for one operationId. Tenant-realm
 * routes default to the application schemes (bearer JWT + tenant API key) —
 * the raw CRUD rows already accept both, so their derived views and commands
 * must too (MCP feedback F2; an x-api-key caller hit a 401 wall on every
 * hand-written route). Admin control-plane modules pass ["bearerAuth"].
 */
export function registerPolicies(
  op: string,
  roles: string[],
  schemes: string[] = [...APPLICATION_AUTH_SCHEMES],
): void {
  POLICIES[op] = { schemes: [...schemes], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => rolesInclude(ctx, roles);
}

/** The standard tenant-realm route preamble: authenticate → rate-limit → tenant → authorize. */
export async function routePreamble(req: FastifyRequest, reply: FastifyReply, op: string): Promise<void> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, op);
}
