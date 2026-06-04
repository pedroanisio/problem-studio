// SPECFORGE:GENERATED
// Source: operations.queries.ListStudiosForProblem
// Spec path: /operations/queries/ListStudiosForProblem
// Generated query handler

import type { FastifyReply, FastifyRequest } from "fastify";
import { ListStudiosForProblemQuerySchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { DomainError } from "../../errors.js";

export async function handleListStudiosForProblem(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  // CR9: rate-limit AFTER authenticate so the bucket key uses req.auth.subject
  // (per-principal) instead of falling through to per-IP.
  rateLimit(req, reply);
  attachTenant(req);

  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = ListStudiosForProblemQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "ListStudiosForProblem");
  throw new DomainError("not_implemented", "query target 'Studio' is not repository-backed; extend the generator or the repo to handle it");
}
