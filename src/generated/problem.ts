// SPECFORGE:GENERATED — problem+json (RFC 9457) error envelope
import type { FastifyReply, FastifyRequest } from "fastify";
import { DomainError, ERROR_TAXONOMY } from "./errors.js";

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
    return sendProblem(reply, err.status, "https://errors.example/" + err.errorClass, err.errorClass, err.message);
  }
  if (err instanceof Error) {
    return sendProblem(reply, 500, "https://errors.example/internal", "internal_error", err.message);
  }
  return sendProblem(reply, 500, "https://errors.example/internal", "internal_error", String(err));
}

export { ERROR_TAXONOMY };
