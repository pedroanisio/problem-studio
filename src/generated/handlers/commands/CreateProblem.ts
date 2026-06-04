// SPECFORGE:GENERATED
// Source: operations.commands.CreateProblem
// Spec path: /operations/commands/CreateProblem
// Generated command handler

import type { FastifyReply, FastifyRequest } from "fastify";
import { CreateProblemCommandSchema, CreateProblemResponseSchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { readKey, hashBody, previousOutcome, failOnConflict, rememberOutcome, principalScope } from "../../middleware/idempotency.js";
import { RUNTIME_CONFIG } from "../../config.js";
import { DomainError } from "../../errors.js";
import { enqueueEvent } from "../../outbox.js";
import { randomUUID } from "node:crypto";
import { insertProblem } from "../../repos/index.js";

export async function handleCreateProblem(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  // CR9: rate-limit AFTER authenticate so req.auth.subject is populated and
  // the per-tenant / per-principal bucket key actually fires. Pre-fix,
  // rateLimit ran in an onRequest hook which silently fell through to IP-keyed.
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

  // CR29 (rc4 M-5): merge req.params into the parse source so path
  // parameters (e.g. :tenant_id, :code) are honored. Pre-fix only
  // req.body fed safeParse; the URL's tenant id was silently ignored
  // and a client could address tenant A in the URL while sending tenant B
  // in the body.
  const __pathParams = (req.params as Record<string, unknown> | undefined) ?? {};
  const __bodyParams = (req.body as Record<string, unknown> | undefined) ?? {};

  // Path params take precedence: path overrides body for any shared key.
  const __mergedInput = { ...__bodyParams, ...__pathParams };
  const parsed = CreateProblemCommandSchema.safeParse(__mergedInput);
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error?.message ?? "invalid request");
  authorize(req, "CreateProblem");
  const cmd = parsed.data;


  // Spec: Problem.createdAt / updatedAt are Timestamp, cardinality 1 (required)
  // and absent from the command schema — i.e. server-injected. Inject them here
  // so the created entity satisfies its declared shape and the event / response
  // carry the required temporal fields instead of silently omitting them.
  const result = { id: randomUUID(), ...cmd, "createdAt": new Date(), "updatedAt": new Date(), version: 1 };

  // Persist the aggregate. The repository owns the Drizzle insert; a failure
  // here surfaces as a 500 rather than a silent success with no row written.
  await insertProblem(result);

  await enqueueEvent("ProblemCreated", result as unknown as Record<string, unknown>, req.tenant?.tenantId ?? null);
  const responsePayload = {
    ...(result as Record<string, unknown>),
    "createdAt": (result as Record<string, unknown>)["createdAt"] instanceof Date ? ((result as Record<string, unknown>)["createdAt"] as Date).toISOString() : (result as Record<string, unknown>)["createdAt"],
    "updatedAt": (result as Record<string, unknown>)["updatedAt"] instanceof Date ? ((result as Record<string, unknown>)["updatedAt"] as Date).toISOString() : (result as Record<string, unknown>)["updatedAt"],
  };

  // G11: validate the response shape against the declared successKind so a
  // hand-edited handler that drifts from the spec produces a loud 500 instead
  // of a silently malformed body. Skipped under mvp where the stub middleware
  // is intentionally permissive.
  const __response = CreateProblemResponseSchema.safeParse(responsePayload);
  if (!__response.success) {
    throw new DomainError("internal_error", "CreateProblem: handler return shape does not match declared successKind='entity': " + (__response.error?.message ?? "shape mismatch"));
  }
  reply.code(201);
  if (idem) await rememberOutcome(req.tenant!.tenantId, idemScope, idem, RUNTIME_CONFIG.idempotencyTtlS, responsePayload, 201, bodyHash);
  return responsePayload;
}
