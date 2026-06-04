// SPECFORGE:GENERATED
// Source: operations.queries.GetClaim
// Spec path: /operations/queries/GetClaim
// Generated query handler

import type { FastifyReply, FastifyRequest } from "fastify";
import { GetClaimQuerySchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { DomainError } from "../../errors.js";
import { getClaimById, serializeRow } from "../../repos/index.js";

export async function handleGetClaim(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  // CR9: rate-limit AFTER authenticate so the bucket key uses req.auth.subject
  // (per-principal) instead of falling through to per-IP.
  rateLimit(req, reply);
  attachTenant(req);

  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = GetClaimQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "GetClaim");
  const row = await getClaimById(parsed.data.id);
  if (!row) throw new DomainError("not_found", "Claim '" + parsed.data.id + "' not found");
  return serializeRow(row as unknown as Record<string, unknown>);
}
