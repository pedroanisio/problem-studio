// SPECFORGE:GENERATED (hand-added: spec-extension Source create handler)
// Source: data_model.entities.Source (no spec operation; extension)
// Generated-style command handler. Source has no `version` column.

import type { FastifyReply, FastifyRequest } from "fastify";
import { CreateSourceCommandSchema, CreateSourceResponseSchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { readKey, hashBody, previousOutcome, failOnConflict, rememberOutcome, principalScope } from "../../middleware/idempotency.js";
import { RUNTIME_CONFIG } from "../../config.js";
import { DomainError } from "../../errors.js";
import { randomUUID } from "node:crypto";
import { insertSource, serializeRow } from "../../repos/index.js";

export async function handleCreateSource(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);

  const idem = readKey(req);
  const idemScope = principalScope(req);
  const bodyHash = idem ? hashBody(req.body) : "";
  if (idem) {
    const prev = await previousOutcome(req.tenant!.tenantId, idemScope, idem);
    if (prev) {
      failOnConflict(prev, bodyHash, "idempotency_conflict");
      reply.code(prev.status); return prev.body;
    }
  }

  const __pathParams = (req.params as Record<string, unknown> | undefined) ?? {};
  const __bodyParams = (req.body as Record<string, unknown> | undefined) ?? {};
  const __mergedInput = { ...__bodyParams, ...__pathParams };
  const parsed = CreateSourceCommandSchema.safeParse(__mergedInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "CreateSource");
  const cmd = parsed.data;

  const result = { id: randomUUID(), ...cmd, createdAt: new Date(), updatedAt: new Date() };
  await insertSource(result);

  const responsePayload = serializeRow(result as unknown as Record<string, unknown>);
  const __response = CreateSourceResponseSchema.safeParse(responsePayload);
  if (!__response.success) {
    throw new DomainError("internal_error", "CreateSource: handler return shape does not match Source: " + (__response.error?.message ?? "shape mismatch"));
  }
  reply.code(201);
  if (idem) await rememberOutcome(req.tenant!.tenantId, idemScope, idem, RUNTIME_CONFIG.idempotencyTtlS, responsePayload, 201, bodyHash);
  return responsePayload;
}
