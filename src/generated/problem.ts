// problem+json (RFC 9457) error envelope
import type { FastifyReply, FastifyRequest } from "fastify";
import { defaultRemediation, DomainError, ERROR_REGISTRY, ERROR_TAXONOMY, type ErrorEnvelope } from "./errors.js";
import { Errors } from "../application/errors/factories.js";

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
      type: "https://errors.example/" + err.errorClass,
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
    return reply.code(row.status).header("Content-Type", "application/problem+json").send(body);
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
      return sendProblem(reply, sc, "https://errors.example/" + title, title, detail);
    }
  }
  if (err instanceof Error) {
    return handleError(req, reply, Errors.internalError(err.message));
  }
  return handleError(req, reply, Errors.internalError(String(err)));
}

export { ERROR_TAXONOMY };
