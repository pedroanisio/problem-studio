// SPECFORGE:GENERATED (hand-added: spec-extension Source list handler)
import type { FastifyReply, FastifyRequest } from "fastify";
import { ListSourcesForProblemQuerySchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { DomainError } from "../../errors.js";
import { listSourcesByProblem, serializeRow } from "../../repos/index.js";

export async function handleListSourcesForProblem(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);

  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = ListSourcesForProblemQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "ListSourcesForProblem");
  const rows = await listSourcesByProblem(parsed.data.problemId, parsed.data.limit ?? 200);
  return { items: rows.map((r) => serializeRow(r as unknown as Record<string, unknown>)), nextCursor: null };
}
