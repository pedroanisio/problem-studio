// SPECFORGE:GENERATED (hand-added: spec-extension Fact create handler)
// Source: data_model.entities.Fact (no spec operation; extension)
// Generated-style command handler

import type { FastifyReply, FastifyRequest } from "fastify";
import { CreateFactCommandSchema, CreateFactResponseSchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { readKey, hashBody, previousOutcome, failOnConflict, rememberOutcome, principalScope } from "../../middleware/idempotency.js";
import { RUNTIME_CONFIG } from "../../config.js";
import { DomainError } from "../../errors.js";
import { randomUUID } from "node:crypto";
import { insertFact, serializeRow } from "../../repos/index.js";

export async function handleCreateFact(req: FastifyRequest, reply: FastifyReply) {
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
  const parsed = CreateFactCommandSchema.safeParse(__mergedInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "CreateFact");
  const cmd = parsed.data;

  const result = { id: randomUUID(), ...cmd, createdAt: new Date(), updatedAt: new Date(), version: 1 };
  await insertFact(result);

  const responsePayload = serializeRow(result as unknown as Record<string, unknown>);
  const __response = CreateFactResponseSchema.safeParse(responsePayload);
  if (!__response.success) {
    throw new DomainError("internal_error", "CreateFact: handler return shape does not match Fact: " + (__response.error?.message ?? "shape mismatch"));
  }
  reply.code(201);
  if (idem) await rememberOutcome(req.tenant!.tenantId, idemScope, idem, RUNTIME_CONFIG.idempotencyTtlS, responsePayload, 201, bodyHash);
  return responsePayload;
}
