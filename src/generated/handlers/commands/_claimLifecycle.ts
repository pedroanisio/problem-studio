// SPECFORGE:GENERATED (hand-extended: claim lifecycle state machine)
//
// Shared engine for the Claim transition commands (Submit/Verify/Contest/
// Refute/Supersede/Retract). Each command in the spec declares
// `effect: { op: "transition", from_states, to_state }` plus the error set
// { not_found, version_conflict, precondition_failed, forbidden, unauthorized }.
// This realizes that contract once so the six handlers stay thin and identical
// in behavior:
//   1. resolve the target claim by path id           -> not_found (404)
//   2. optional optimistic concurrency via If-Match  -> version_conflict (409)
//   3. enforce from_states membership                -> precondition_failed (412)
//   4. write to_state, bump version, stamp updatedAt  (guarded OCC update)
//   5. emit the declared domain event (if any)

import type { FastifyRequest } from "fastify";
import { DomainError } from "../../errors.js";
import { enqueueEvent } from "../../outbox.js";
import { getClaimById, updateClaim, type ClaimRow } from "../../repos/index.js";
import type { VerificationForce, VerificationOutcome } from "../../types.js";

export interface ClaimTransition {
  /** Operation name, used in error messages. */
  op: string;
  /** Legal source states (spec `from_states`). */
  fromStates: string[];
  /** Destination state (spec `to_state`). */
  toState: string;
  /**
   * Verification record to stamp onto the claim. The transition commands carry
   * no request body, so the record is derived from the transition semantics
   * (a verify implies a passing/sufficient check; a refute implies a refuting
   * fail). Omitted for transitions that record no verification.
   */
  verification?: { force: VerificationForce; outcome: VerificationOutcome };
  /** Domain event to emit on success (spec `emits`), if any. */
  emit?: string;
}

/**
 * Parse an `If-Match` header as an integer row version for optimistic
 * concurrency. Accepts a bare integer or an ETag-style quoted/weak value.
 * Returns null when the header is absent or unparseable (no version check).
 */
function readIfMatchVersion(req: FastifyRequest): number | null {
  const raw = req.headers["if-match"];
  if (typeof raw !== "string" || raw.length === 0) return null;
  const cleaned = raw.replace(/^W\//, "").replace(/"/g, "").trim();
  const n = Number(cleaned);
  return Number.isInteger(n) ? n : null;
}

export async function applyClaimTransition(req: FastifyRequest, t: ClaimTransition): Promise<ClaimRow> {
  const claimId = (req.params as Record<string, unknown> | undefined)?.id;
  if (typeof claimId !== "string" || claimId.length === 0) {
    throw new DomainError("validation_failed", "missing claim id in path");
  }

  const claim = await getClaimById(claimId);
  if (!claim) throw new DomainError("not_found", "Claim '" + claimId + "' not found");

  const ifMatch = readIfMatchVersion(req);
  if (ifMatch !== null && ifMatch !== claim.version) {
    throw new DomainError(
      "version_conflict",
      "If-Match version " + ifMatch + " does not match current version " + claim.version,
    );
  }

  if (!t.fromStates.includes(claim.lifecycleState)) {
    throw new DomainError(
      "precondition_failed",
      "cannot " + t.op + ": claim is in state '" + claim.lifecycleState +
        "', expected one of [" + t.fromStates.join(", ") + "]",
    );
  }

  const patch: Record<string, unknown> = {
    lifecycleState: t.toState,
    updatedAt: new Date(),
    version: claim.version + 1,
  };
  if (t.verification) patch.verifications = t.verification;

  const updated = await updateClaim(claimId, claim.version, patch);
  if (!updated) throw new DomainError("version_conflict", "claim '" + claimId + "' was modified concurrently");

  if (t.emit) {
    await enqueueEvent(t.emit, updated as unknown as Record<string, unknown>, req.tenant?.tenantId ?? null);
  }
  return updated;
}
