// hand-added: spec-extension Source get handler
import type { FastifyReply, FastifyRequest } from "fastify";
import { GetSourceQuerySchema } from "../../types.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant, withRequestTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { Errors } from "../../../application/errors/factories.js";
import { getSourceById, serializeRow } from "../../repos/index.js";

export async function handleGetSource(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);

  return withRequestTenant(req, async () => {
  const __queryInput = { ...(req.params as Record<string, unknown> || {}), ...(req.query as Record<string, unknown> || {}) };
  const parsed = GetSourceQuerySchema.safeParse(__queryInput);
  if (!parsed.success) throw Errors.validationFailed(parsed.error?.message ?? "invalid request");
  authorize(req, "GetSource");
  const row = await getSourceById(parsed.data.id);
  if (!row) throw Errors.notFound("Source '" + parsed.data.id + "' not found");
  return serializeRow(row as unknown as Record<string, unknown>);
  });
}
