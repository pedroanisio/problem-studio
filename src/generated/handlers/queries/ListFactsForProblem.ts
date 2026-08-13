// hand-added: spec-extension Fact list handler
import type { FastifyReply, FastifyRequest } from "fastify";
import { ListFactsForProblemQuerySchema } from "../../types.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant, withRequestTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { Errors } from "../../../application/errors/factories.js";
import { listFactsByProblem, serializeRow } from "../../repos/index.js";

export async function handleListFactsForProblem(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);

  return withRequestTenant(req, async () => {
  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = ListFactsForProblemQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw Errors.validationFailed(parsed.error?.message ?? "invalid request");
  authorize(req, "ListFactsForProblem");
  const rows = await listFactsByProblem(parsed.data.problemId, parsed.data.limit ?? 200);
  return { items: rows.map((r) => serializeRow(r as unknown as Record<string, unknown>)), nextCursor: null };
  });
}
