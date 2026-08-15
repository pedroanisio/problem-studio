// problem+json (RFC 9457) error envelope
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  defaultRemediation,
  DomainError,
  ERROR_REGISTRY,
  ERROR_TAXONOMY,
  ExternalInputRejectedError,
  ExternalServiceError,
  problemTypeUri,
  type ErrorEnvelope,
} from "./errors.js";
import { Errors } from "../application/errors/factories.js";
import { lawById } from "../domain/laws.js";
import { countGatedWrite, log, metrics } from "./middleware/observability.js";

/**
 * ADR-0024 (A2): count and log every refusal, by LAW.
 *
 * `http_requests_total` knows routes and statuses, so a 422 said that SOMETHING
 * was refused and never which law fired. This is the one function every refusal
 * passes through on its way to becoming a response, which makes it the honest
 * place to count: it counts what actually reached the client, and a future gate
 * cannot be un-instrumented without bypassing the error handler itself.
 *
 * Labels are bounded to the law registry, the rule set and the outcome — never
 * a claim id or a tenant. Unbounded label cardinality is the standard way a
 * metrics endpoint becomes an outage; per-row detail belongs in the audit log,
 * which is queryable. A counter is not a database.
 *
 * This NEVER throws. Telemetry observes the contract; it must not shape it, and
 * a metrics failure turning a clean 422 into a 500 is the classic own-goal.
 */
function recordRefusal(req: FastifyRequest, err: DomainError, body: ErrorEnvelope): void {
  try {
    // An unregistered law would be a build error at the emit site; "unknown"
    // here is the runtime backstop rather than a crash inside telemetry.
    const law = err.law == null ? "none" : (lawById(err.law)?.metric ?? "unknown");
    const rule = body.violations?.[0]?.rule ?? "none";
    metrics
      .counter("frame_law_refusals_total", "Refused writes by FRAME law and violated rule (ADR-0024).")
      .inc({ law, rule });
    log.info(
      {
        event: "enforcement.refused",
        law: err.law ?? null,
        rule,
        code: body.code,
        remediation: body.remediation?.action,
        status: body.status,
        tenantId: (req as { tenant?: { tenantId?: string } }).tenant?.tenantId ?? null,
        requestId: body.instance ?? null,
      },
      "enforcement.refused",
    );
    // The write was subject to a gate and did not complete — the complement of
    // the `allowed` count the factory records on success.
    const gated = (req as { __gatedEntity?: string }).__gatedEntity;
    if (gated) countGatedWrite(gated, "refused");
  } catch {
    // Deliberately swallowed: see the contract note above.
  }
}

export function sendProblem(
  reply: FastifyReply,
  status: number,
  type: string,
  title: string,
  detail?: string,
  extras?: Record<string, unknown>,
) {
  reply.code(status).header("Content-Type", "application/problem+json").send({
    type,
    title,
    status,
    detail,
    ...(extras || {}),
  });
}

export function handleError(req: FastifyRequest, reply: FastifyReply, err: unknown) {
  if (err instanceof DomainError) {
    const row = ERROR_REGISTRY[err.errorClass];
    const remediation = err.extra.remediation ?? defaultRemediation(err.errorClass);
    const retryAfter = err.extra.retryAfter ?? (remediation.action === "wait_retry" ? remediation.retryAfter : undefined);
    const body: ErrorEnvelope = {
      type: problemTypeUri(err.errorClass),
      title: err.errorClass,
      status: row.status,
      detail: err.message,
      instance: typeof req.id === "string" ? req.id : undefined,
      code: row.code,
      retryable: row.retryable,
      law: err.law,
      remediation,
      ...(err.extra.violations ? { violations: err.extra.violations } : {}),
      ...(retryAfter != null ? { retryAfter } : {}),
    };
    recordRefusal(req, err, body);
    return reply.code(row.status).header("Content-Type", "application/problem+json").send(body);
  }
  // An upstream dependency failed. This is a 502 the caller can retry with
  // backoff, NOT a 500 fault of ours — reporting it as `internal_error` told the
  // agent to escalate to a human over a transient dependency blip.
  if (err instanceof ExternalServiceError) {
    return handleError(req, reply, Errors.externalServiceFailed(err.message));
  }
  // The caller's input broke an external service's contract before we called it:
  // a 422 they can correct, not a fault of ours.
  if (err instanceof ExternalInputRejectedError) {
    return handleError(
      req,
      reply,
      Errors.validationFailed(err.message, [{ path: err.path, rule: err.rule, expected: err.expected }]),
    );
  }
  // Framework / client errors (e.g. Fastify's content-type and body-parser
  // errors: FST_ERR_CTP_INVALID_MEDIA_TYPE -> 415, FST_ERR_CTP_EMPTY_JSON_BODY
  // -> 400) carry their own 4xx statusCode. Honor it instead of masking every
  // non-DomainError as 500 — a client mistake must not read as a server fault.
  if (err && typeof err === "object") {
    const sc = (err as { statusCode?: unknown }).statusCode;
    if (typeof sc === "number" && sc >= 400 && sc < 500) {
      const code = (err as { code?: unknown }).code;
      const title = typeof code === "string" && code.length > 0 ? code : "bad_request";
      const detail = err instanceof Error ? err.message : String(err);
      return sendProblem(reply, sc, problemTypeUri(title), title, detail);
    }
  }
  if (err instanceof Error) {
    return handleError(req, reply, Errors.internalError(err.message));
  }
  return handleError(req, reply, Errors.internalError(String(err)));
}

export { ERROR_TAXONOMY };
