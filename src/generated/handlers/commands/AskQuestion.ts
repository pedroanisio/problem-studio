import type { FastifyReply, FastifyRequest } from "fastify";
import { AskQuestionCommandSchema, AskQuestionResponseSchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant, withRequestTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { readKey, hashBody, previousOutcome, failOnConflict, rememberOutcome, principalScope } from "../../middleware/idempotency.js";
import { RUNTIME_CONFIG } from "../../config.js";
import { Errors } from "../../../application/errors/factories.js";
import { validationErrorFromZod } from "../../../application/errors/validation.js";
import { enqueueEvent } from "../../outbox.js";
import { randomUUID } from "node:crypto";
import { getProblemById, insertQuestion } from "../../repos/index.js";

export async function handleAskQuestion(req: FastifyRequest, reply: FastifyReply) {
  await authenticate(req, ["bearerAuth"]);
  // CR9: rate-limit AFTER authenticate so req.auth.subject is populated and
  // the per-tenant / per-principal bucket key actually fires. Pre-fix,
  // rateLimit ran in an onRequest hook which silently fell through to IP-keyed.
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

  // CR29 (rc4 M-5): merge req.params into the parse source so path
  // parameters (e.g. :tenant_id, :code) are honored. Pre-fix only
  // req.body fed safeParse; the URL's tenant id was silently ignored
  // and a client could address tenant A in the URL while sending tenant B
  // in the body.
  const __pathParams = (req.params as Record<string, unknown> | undefined) ?? {};
  const __bodyParams = (req.body as Record<string, unknown> | undefined) ?? {};

  // Path params take precedence: path overrides body for any shared key.
  const __mergedInput = { ...__bodyParams, ...__pathParams };
  const parsed = AskQuestionCommandSchema.safeParse(__mergedInput);
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  authorize(req, "AskQuestion");
  const cmd = parsed.data;

  const problem = await getProblemById(cmd.problemId);
  if (!problem) throw Errors.referenceNotFound({ field: "problemId", value: cmd.problemId, target: "problems" });
  if (!req.tenant!.isAdmin && problem.tenantId !== req.tenant!.tenantId) {
    throw Errors.forbidden("tenant cannot create a question for another tenant's problem");
  }

  // Spec: Question.createdAt / updatedAt are Timestamp, cardinality 1 (required)
  // and absent from the command schema — i.e. server-injected. Inject them here
  // so the created entity satisfies its declared shape and the response carries
  // the required temporal fields instead of silently omitting them.
  const result = {
    id: randomUUID(),
    tenantId: problem.tenantId,
    ...cmd,
    "createdAt": new Date(),
    "updatedAt": new Date(),
    version: 1,
  };

  // Persist the aggregate; a write failure surfaces as 500, not silent success.
  await insertQuestion(result);
  const responsePayload = {
    ...(result as Record<string, unknown>),
    "createdAt": (result as Record<string, unknown>)["createdAt"] instanceof Date ? ((result as Record<string, unknown>)["createdAt"] as Date).toISOString() : (result as Record<string, unknown>)["createdAt"],
    "updatedAt": (result as Record<string, unknown>)["updatedAt"] instanceof Date ? ((result as Record<string, unknown>)["updatedAt"] as Date).toISOString() : (result as Record<string, unknown>)["updatedAt"],
  };

  // G11: validate the response shape against the declared successKind so a
  // hand-edited handler that drifts from the spec produces a loud 500 instead
  // of a silently malformed body. Skipped under mvp where the stub middleware
  // is intentionally permissive.
  const __response = AskQuestionResponseSchema.safeParse(responsePayload);
  if (!__response.success) {
    throw Errors.internalError("AskQuestion: handler return shape does not match declared successKind='entity': " + (__response.error?.message ?? "shape mismatch"));
  }
  reply.code(201);
  if (idem) await rememberOutcome(req.tenant!.tenantId, idemScope, idem, RUNTIME_CONFIG.idempotencyTtlS, responsePayload, 201, bodyHash);
  return responsePayload;
  });
}
