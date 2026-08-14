// Shared command-request pipeline (D2, BEST_PRACTICES_ALIGNMENT.md).
//
// Every command handler runs the same request discipline: authenticate →
// rate-limit → tenant scope → idempotency replay → CR29 input merge →
// schema validation → RBAC → core business logic → G11 response-shape guard
// → idempotency record. This used to be pasted into each handler, so
// ordering fixes (CR9, CR29) had to be re-applied N times; this module is
// now the single authoritative representation. Handler-specific behavior
// (persistence, outbox events, payload serialization) stays in the
// handler's `core` callback.
import type { FastifyReply, FastifyRequest } from "fastify";
import { authenticate, APPLICATION_AUTH_SCHEMES } from "./auth.js";
import { POLICIES } from "./rbac.js";
import { authorize } from "./rbac.js";
import { attachTenant, withRequestTenant } from "./tenant.js";
import { rateLimit } from "./rateLimit.js";
import { readKey, hashBody, previousOutcome, failOnConflict, rememberOutcome, principalScope } from "./idempotency.js";
import { RUNTIME_CONFIG } from "../config.js";
import { Errors } from "../../application/errors/factories.js";
import { validationErrorForField, validationErrorFromZod } from "../../application/errors/validation.js";

// Minimal structural view of a Zod schema — keeps this module decoupled from
// the concrete schema generics in types.ts.
import type { ZodError } from "zod";
interface ParseOutcome {
  success: boolean;
  data?: unknown;
  error?: ZodError;
}
interface SchemaLike {
  safeParse(input: unknown): ParseOutcome;
}

export interface CommandPipelineSpec {
  /** RBAC command name, e.g. "AskQuestion". */
  commandName: string;
  commandSchema: SchemaLike;
  responseSchema: SchemaLike;
  /** Status for a fresh (non-replayed) success, e.g. 201 or 200. */
  successStatus: number;
  /** G11 message prefix; ": <zod detail>" is appended on violation. */
  shapeErrorMessage: string;
  /** CR29 strict variant: reject a path/body `id` mismatch (commands addressed as /:id). */
  pathBodyIdMustMatch?: boolean;
}

// CR29 (rc4 M-5): merge req.params into the parse source so path parameters
// (e.g. :tenant_id, :code) are honored. Pre-fix only req.body fed safeParse;
// the URL's tenant id was silently ignored and a client could address tenant
// A in the URL while sending tenant B in the body. Path params take
// precedence: path overrides body for any shared key. The strict variant
// additionally rejects an explicit `id` disagreement instead of silently
// letting the path win.
export function mergeCommandInput(
  params: unknown,
  body: unknown,
  pathBodyIdMustMatch: boolean,
): Record<string, unknown> {
  const pathParams = (params as Record<string, unknown> | undefined) ?? {};
  const bodyParams = (body as Record<string, unknown> | undefined) ?? {};
  if (
    pathBodyIdMustMatch &&
    typeof pathParams["id"] === "string" &&
    typeof bodyParams["id"] === "string" &&
    pathParams["id"] !== bodyParams["id"]
  ) {
    throw validationErrorForField({
      message: "id in path does not match id in body",
      path: "/id",
      value: bodyParams["id"],
      rule: "path-body-id-match",
      expected: pathParams["id"] as string,
    });
  }
  return { ...bodyParams, ...pathParams };
}

export async function runCommandPipeline(
  req: FastifyRequest,
  reply: FastifyReply,
  spec: CommandPipelineSpec,
  core: (cmd: never, req: FastifyRequest) => Promise<unknown>,
): Promise<unknown> {
  // The POLICIES registry is the law on acceptable schemes (F2: tenant-realm
  // commands accept bearer JWT and tenant x-api-key alike); a pipeline that
  // hardcodes a subset turns the spec's security declaration into fiction.
  await authenticate(req, [...(POLICIES[spec.commandName]?.schemes ?? APPLICATION_AUTH_SCHEMES)]);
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
        reply.code(prev.status);
        return prev.body;
      }
    }

    const mergedInput = mergeCommandInput(req.params, req.body, spec.pathBodyIdMustMatch === true);
    const parsed = spec.commandSchema.safeParse(mergedInput);
    if (!parsed.success) throw validationErrorFromZod(parsed.error);
    authorize(req, spec.commandName);

    const responsePayload = await core(parsed.data as never, req);

    // G11: validate the response shape against the declared successKind so a
    // hand-edited handler that drifts from the spec produces a loud 500
    // instead of a silently malformed body.
    const shape = spec.responseSchema.safeParse(responsePayload);
    if (!shape.success) {
      throw Errors.internalError(spec.shapeErrorMessage + ": " + (shape.error?.message ?? "shape mismatch"));
    }
    reply.code(spec.successStatus);
    if (idem) {
      await rememberOutcome(req.tenant!.tenantId, idemScope, idem, RUNTIME_CONFIG.idempotencyTtlS, responsePayload, spec.successStatus, bodyHash);
    }
    return responsePayload;
  });
}
