// hand-added: spec-extension Source create handler
// Generated-style command handler. Source has no `version` column.

import type { FastifyReply, FastifyRequest } from "fastify";
import { CreateSourceCommandSchema, CreateSourceResponseSchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant, withRequestTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { readKey, hashBody, previousOutcome, failOnConflict, rememberOutcome, principalScope } from "../../middleware/idempotency.js";
import { RUNTIME_CONFIG } from "../../config.js";
import { Errors } from "../../../application/errors/factories.js";
import { validationErrorFromZod } from "../../../application/errors/validation.js";
import { randomUUID } from "node:crypto";
import { getProblemById, insertSource, serializeRow } from "../../repos/index.js";

export async function handleCreateSource(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);

  return withRequestTenant(req, async () => {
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
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  authorize(req, "CreateSource");
  const cmd = parsed.data;

  const problem = await getProblemById(cmd.problemId);
  if (!problem) throw Errors.referenceNotFound({ field: "problemId", value: cmd.problemId, target: "problems" });
  if (!req.tenant!.isAdmin && problem.tenantId !== req.tenant!.tenantId) {
    throw Errors.forbidden("tenant cannot create a source for another tenant's problem");
  }

  const result = { id: randomUUID(), tenantId: problem.tenantId, ...cmd, createdAt: new Date(), updatedAt: new Date() };
  await insertSource(result);

  const responsePayload = serializeRow(result as unknown as Record<string, unknown>);
  const __response = CreateSourceResponseSchema.safeParse(responsePayload);
  if (!__response.success) {
    throw Errors.internalError("CreateSource: handler return shape does not match Source: " + (__response.error?.message ?? "shape mismatch"));
  }
  reply.code(201);
  if (idem) await rememberOutcome(req.tenant!.tenantId, idemScope, idem, RUNTIME_CONFIG.idempotencyTtlS, responsePayload, 201, bodyHash);
  return responsePayload;
  });
}
