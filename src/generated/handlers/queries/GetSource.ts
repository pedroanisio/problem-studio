// SPECFORGE:GENERATED (hand-added: spec-extension Source get handler)
import type { FastifyReply, FastifyRequest } from "fastify";
import { GetSourceQuerySchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { DomainError } from "../../errors.js";
import { getSourceById, serializeRow } from "../../repos/index.js";

export async function handleGetSource(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);

  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = GetSourceQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "GetSource");
  const row = await getSourceById(parsed.data.id);
  if (!row) throw new DomainError("not_found", "Source '" + parsed.data.id + "' not found");
  return serializeRow(row as unknown as Record<string, unknown>);
}
