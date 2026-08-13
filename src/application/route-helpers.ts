// Shared plumbing for hand-written (non-CRUD) routes. Before this module the
// same four helpers were pasted into every route file (rolesInclude existed in
// seven copies); an auth-preamble change had to be found by grep. One import
// replaces the block:
//
//   import { ANY, READ_ROLES, WRITE_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";
//
import type { FastifyReply, FastifyRequest } from "fastify";

import { authenticate } from "../generated/middleware/auth.js";
import { rateLimit } from "../generated/middleware/rateLimit.js";
import { attachTenant } from "../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../generated/middleware/rbac.js";

/** Escape hatch for drizzle's builder-type friction in hand-written queries. */
export const ANY = (x: unknown) => x as any;

export const READ_ROLES = ["viewer", "researcher", "admin"];
export const WRITE_ROLES = ["researcher", "admin"];

export function rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

/**
 * Declare an auth policy + role predicate for one operationId. Hand-written
 * routes default to bearer-only; the CRUD registrar passes the application
 * schemes (bearer + tenant API key).
 */
export function registerPolicies(op: string, roles: string[], schemes: string[] = ["bearerAuth"]): void {
  POLICIES[op] = { schemes: [...schemes], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => rolesInclude(ctx, roles);
}

/** The standard hand-written-route preamble: authenticate → rate-limit → tenant → authorize. */
export async function routePreamble(req: FastifyRequest, reply: FastifyReply, op: string): Promise<void> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, op);
}
