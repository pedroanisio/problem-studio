// SPECFORGE:GENERATED — Optimistic concurrency: row_version + If-Match.
import type { FastifyReply, FastifyRequest } from "fastify";
import { DomainError } from "../errors.js";

/**
 * CR14 (rc3 B-5): readIfMatch returns:
 *   - undefined when the header is absent (legitimate — caller opts into
 *     unconditional update)
 *   - the parsed integer when the header matches the numeric ETag grammar
 *   - throws DomainError("precondition_failed") when present but malformed
 *
 * Pre-fix this returned undefined for both missing and malformed cases,
 * and handlers used `?? current.row_version` — so any caller that sent a
 * malformed header bypassed OCC. RFC 7232 §3.1 requires 412 Precondition
 * Failed on a malformed If-Match.
 */
export function readIfMatch(req: FastifyRequest): number | undefined {
  const raw = req.headers["if-match"];
  if (typeof raw !== "string" || raw.length === 0) return undefined;
  const m = /^(?:W\/)?"?(\d+)"?$/.exec(raw);
  if (!m) {
    throw new DomainError(
      "precondition_failed",
      "If-Match header is malformed: \"" + raw + "\". Expected a strong or weak integer ETag (e.g. \"5\" or W/\"5\") matching the resource's row_version.",
    );
  }
  return Number(m[1]);
}

export function writeETag(reply: FastifyReply, rowVersion: number) {
  reply.header("ETag", '"' + String(rowVersion) + '"');
}

export function ensureMatch(provided: number | undefined, rowVersion: number) {
  if (provided !== undefined && provided !== rowVersion) {
    // CR4: use the spec-declared `version_conflict` class (409) — the
    // previous `conflict` class was not in ERROR_TAXONOMY so DomainError
    // fell back to 500 on every header-OCC mismatch.
    throw new DomainError("version_conflict", "row_version mismatch (If-Match: " + provided + ", actual: " + rowVersion + ")");
  }
}
