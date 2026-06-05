import type { FastifyReply, FastifyRequest } from "fastify";
import { ResolveQuestionCommandSchema, ResolveQuestionResponseSchema } from "../../types.js";
import { authenticate } from "../../middleware/auth.js";
import { authorize } from "../../middleware/rbac.js";
import { attachTenant, withRequestTenant } from "../../middleware/tenant.js";
import { rateLimit } from "../../middleware/rateLimit.js";
import { readKey, hashBody, previousOutcome, failOnConflict, rememberOutcome, principalScope } from "../../middleware/idempotency.js";
import { RUNTIME_CONFIG } from "../../config.js";
import { getQuestionById, updateQuestion, serializeRow } from "../../repos/index.js";
import { enqueueEvent } from "../../outbox.js";
import { Errors } from "../../../application/errors/factories.js";
import { validationErrorForField, validationErrorFromZod } from "../../../application/errors/validation.js";

export async function handleResolveQuestion(req: FastifyRequest, reply: FastifyReply) {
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
  if (
    typeof __pathParams["id"] === "string" &&
    typeof __bodyParams["id"] === "string" &&
    __pathParams["id"] !== __bodyParams["id"]
  ) {
    throw validationErrorForField({
      message: "id in path does not match id in body",
      path: "/id",
      value: __bodyParams["id"],
      rule: "path-body-id-match",
      expected: __pathParams["id"],
    });
  }
  // Path params take precedence: path overrides body for any shared key.
  const __mergedInput = { ...__bodyParams, ...__pathParams };
  const parsed = ResolveQuestionCommandSchema.safeParse(__mergedInput);
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  authorize(req, "ResolveQuestion");
  const cmd = parsed.data;


  // Spec effect: modify Question -> status "resolved" (op: modify).
  const questionId = (cmd as Record<string, unknown>)["questionId"] as string;
  const question = await getQuestionById(questionId);
  if (!question) throw Errors.notFound("Question '" + questionId + "' not found");

  // Optional optimistic concurrency: an If-Match header pins the expected version.
  const __ifMatch = req.headers["if-match"];
  if (typeof __ifMatch === "string" && __ifMatch.length > 0) {
    const expected = Number(__ifMatch.replace(/^W\//, "").replace(/"/g, "").trim());
    if (Number.isInteger(expected) && expected !== question.version) {
      throw Errors.versionConflict("If-Match version " + expected + " does not match current version " + question.version);
    }
  }

  const updated = await updateQuestion(questionId, question.version, {
    status: "resolved",
    updatedAt: new Date(),
    version: question.version + 1,
  });
  if (!updated) throw Errors.versionConflict("question '" + questionId + "' was modified concurrently");
  const responsePayload = serializeRow(updated as unknown as Record<string, unknown>);

  // G11: validate the response shape against the declared successKind so a
  // hand-edited handler that drifts from the spec produces a loud 500 instead
  // of a silently malformed body. Skipped under mvp where the stub middleware
  // is intentionally permissive.
  const __response = ResolveQuestionResponseSchema.safeParse(responsePayload);
  if (!__response.success) {
    throw Errors.internalError("ResolveQuestion: handler return shape does not match declared successKind='entity': " + (__response.error?.message ?? "shape mismatch"));
  }
  reply.code(200);
  if (idem) await rememberOutcome(req.tenant!.tenantId, idemScope, idem, RUNTIME_CONFIG.idempotencyTtlS, responsePayload, 200, bodyHash);
  return responsePayload;
  });
}
