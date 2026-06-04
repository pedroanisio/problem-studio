// SPECFORGE:GENERATED (hand-added: spec-extension Fact get handler)
import type { FastifyReply, FastifyRequest } from "fastify";
import { GetFactQuerySchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { DomainError } from "../../errors.js";
import { getFactById, serializeRow } from "../../repos/index.js";

export async function handleGetFact(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);

  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = GetFactQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "GetFact");
  const row = await getFactById(parsed.data.id);
  if (!row) throw new DomainError("not_found", "Fact '" + parsed.data.id + "' not found");
  return serializeRow(row as unknown as Record<string, unknown>);
}
