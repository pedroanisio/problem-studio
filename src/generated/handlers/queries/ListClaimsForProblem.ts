import type { FastifyReply, FastifyRequest } from "fastify";
import { ListClaimsForProblemQuerySchema } from "../../types.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant, withRequestTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { Errors } from "../../../application/errors/factories.js";
import { listClaimsByProblem, serializeRow } from "../../repos/index.js";

export async function handleListClaimsForProblem(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  // CR9: rate-limit AFTER authenticate so the bucket key uses req.auth.subject
  // (per-principal) instead of falling through to per-IP.
  rateLimit(req, reply);
  attachTenant(req);

  return withRequestTenant(req, async () => {
  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = ListClaimsForProblemQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw Errors.validationFailed(parsed.error?.message ?? "invalid request");
  authorize(req, "ListClaimsForProblem");
  const rows = await listClaimsByProblem(parsed.data.problemId, parsed.data.limit ?? 200);
  return { items: rows.map((r) => serializeRow(r as unknown as Record<string, unknown>)), nextCursor: null };
  });
}
