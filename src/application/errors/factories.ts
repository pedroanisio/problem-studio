import { DomainError, type Remediation, type Violation } from "../../generated/errors.js";
import type { LawId } from "../../domain/laws.js";

export const Errors = {
  /**
   * `law` names the governing FRAME invariant (frame-vocabulary §12); `remediation`
   * overrides the `correct_field` default for rules where no field correction can
   * satisfy them — a circular justification has no value to fix, so telling an
   * agent to correct one is a wrong instruction, not just an unhelpful one.
   */
  validationFailed(message: string, violations: Violation[] = [], law?: LawId, remediation?: Remediation) {
    return new DomainError("validation_failed", message, {
      violations,
      remediation: remediation ?? { action: "correct_field" },
      ...(law !== undefined ? { law } : {}),
    });
  },

  referenceNotFound(input: { field: string; value: string; target: string }) {
    const target = input.target;
    const remediation: Remediation = {
      action: "create_referent",
      resource: target,
      businessKey: input.value,
      then: "retry",
    };
    return new DomainError("reference_not_found", `${input.field} '${input.value}' does not resolve to ${target}`, {
      law: "reference-policy:STRICT",
      violations: [
        {
          path: `/${input.field}`,
          value: input.value,
          rule: "reference-exists",
          expected: target,
          policy: "STRICT",
        },
      ],
      remediation,
    });
  },

  /**
   * A resource addressed by the request does not exist.
   *
   * The input is structured, and required to be: `${entity.name} not found`
   * with no id was the shape twelve CRUD sites shipped, and on a route
   * addressing several resources it does not say which one was wrong. Making
   * the parameter an object rather than a string means a new 404 cannot regress
   * to the anonymous form — the code will not compile.
   *
   * `within` keeps the enclosing scope for a nested resource (an API key of a
   * tenant), so the message stays as informative as the route is.
   */
  notFound(input: { resource: string; id: string; path?: string; within?: { resource: string; id: string } }) {
    const scope = input.within ? ` for ${input.within.resource} '${input.within.id}'` : "";
    return new DomainError("not_found", `${input.resource} '${input.id}' not found${scope}`, {
      violations: [
        {
          path: input.path ?? "/id",
          value: input.id,
          rule: "resource-exists",
          expected: input.resource,
        },
      ],
      remediation: { action: "create_or_fix_id", resource: input.resource, id: input.id },
    });
  },

  /**
   * No route matches. Distinct from `notFound` because there is no resource to
   * create or id to correct — telling an agent to `create_or_fix_id` for an
   * unrouted path would be an instruction it cannot execute.
   */
  routeNotFound(input: { method: string; path: string }) {
    return new DomainError("not_found", `${input.method} ${input.path} not found`, {
      remediation: { action: "abandon" },
    });
  },

  versionConflict(message: string) {
    return new DomainError("version_conflict", message, { remediation: { action: "reread_retry" } });
  },

  duplicateResource(message: string, id: string) {
    return new DomainError("duplicate_resource", message, { remediation: { action: "use_existing", id } });
  },

  idempotencyConflict(message: string) {
    return new DomainError("idempotency_conflict", message, { remediation: { action: "new_idempotency_key" } });
  },

  preconditionFailed(message: string) {
    return new DomainError("precondition_failed", message, { remediation: { action: "reread_retry" } });
  },

  invalidStateTransition(message: string, allowed: string[]) {
    return new DomainError("invalid_state_transition", message, {
      remediation: { action: "legal_transition", allowed },
    });
  },

  rateLimited(message: string, retryAfter: number) {
    return new DomainError("rate_limited", message, {
      retryAfter,
      remediation: { action: "wait_retry", retryAfter },
    });
  },

  unauthorized(message: string) {
    return new DomainError("unauthorized", message, { remediation: { action: "reauthenticate" } });
  },

  forbidden(message: string) {
    return new DomainError("forbidden", message, { remediation: { action: "escalate" } });
  },

  externalServiceFailed(message: string) {
    return new DomainError("external_service_failed", message, { remediation: { action: "backoff_retry" } });
  },

  /**
   * `abandon` is the right default: the operation does not exist here. A
   * capability that is merely UNCONFIGURED is a different situation — an
   * operator sets the variable and it works — so those sites pass `escalate`.
   * Telling an agent to abandon a capability that a config change would enable
   * is a wrong instruction, not merely a vague one.
   */
  notImplemented(message: string, remediation: Remediation = { action: "abandon" }) {
    return new DomainError("not_implemented", message, { remediation });
  },

  internalError(message: string) {
    return new DomainError("internal_error", message, { remediation: { action: "escalate" } });
  },

  // ── Epistemic refusals (ADR-0016) ──────────────────────────────────────────
  // These are `validation_failed` on the wire — the class is unchanged — but the
  // remediation names the epistemic move instead of `correct_field`. None of
  // them can be satisfied by setting a field to `expected` and resubmitting, so
  // an SDK remediation engine acting on `correct_field` would loop.

  /** C2, first half: no evidence of qualifying strength supports the target status. */
  addEvidenceRequired(input: { message: string; claimId: string; acceptableEvidenceTypes: string[] }) {
    return new DomainError("validation_failed", input.message, {
      law: "C2",
      violations: [{ path: "/qualityStatus", rule: "claim-evidence-law", expected: input.message }],
      remediation: {
        action: "add_evidence",
        claimId: input.claimId,
        acceptableEvidenceTypes: input.acceptableEvidenceTypes,
      },
    });
  },

  /** C2, second half: evidence exists, but nobody recorded that they ran the verification. */
  verificationRecordRequired(input: { message: string; claimId: string }) {
    return new DomainError("validation_failed", input.message, {
      law: "C2",
      violations: [{ path: "/qualityStatus", rule: "claim-verification-record", expected: input.message }],
      remediation: { action: "record_verification", claimId: input.claimId },
    });
  },

  /** Use forces disposition: an unreviewed claim may not serve as a premise. */
  dispositionRequired(input: { message: string; claimIds: string[]; frameSessionId: string }) {
    return new DomainError("validation_failed", input.message, {
      law: "VISION:methodic-doubt",
      violations: [
        { path: "/members", value: input.claimIds, rule: "use-forces-disposition", expected: input.message },
      ],
      remediation: {
        action: "dispose_claim",
        claimIds: input.claimIds,
        frameSessionId: input.frameSessionId,
        disposition: "accepted",
      },
    });
  },

  /**
   * ADR-0021: a premise-bearing write must name the session doing the leaning.
   * Before this, `enforceDispositionGate` returned early on a null session, so
   * omitting one optional field skipped "use forces disposition" entirely — one
   * agent could lift the guarantee for every other agent on the ledger.
   */
  sessionRequired(input: { message: string; path: string; claimIds: string[] }) {
    return new DomainError("validation_failed", input.message, {
      law: "VISION:methodic-doubt",
      violations: [
        { path: input.path, value: input.claimIds, rule: "session-required", expected: input.message },
      ],
      remediation: {
        action: "dispose_claim",
        claimIds: input.claimIds,
        disposition: "accepted",
      },
    });
  },

  /**
   * ADR-0023: the subject is leased by another session. The refusal must name
   * WHO and UNTIL WHEN — a conflict that does not say who holds it leaves the
   * agent with no move except blind retry.
   *
   * This refuses the LEASE only. Leases are advisory: the underlying claim
   * remains writable by anyone, which is what stops a forgotten lease from
   * stranding work.
   */
  leaseHeld(input: { subjectType: string; subjectId: string; frameSessionId: string; expiresAt: Date }) {
    const retryAfter = Math.max(1, Math.ceil((input.expiresAt.getTime() - Date.now()) / 1000));
    return new DomainError(
      "lease_held",
      `${input.subjectType} '${input.subjectId}' is leased by session '${input.frameSessionId}' until `
        + `${input.expiresAt.toISOString()} — leases are advisory, so you may still write to it; this `
        + `refuses only the duplicate claim of work`,
      {
        violations: [
          {
            path: "/subjectId",
            value: input.subjectId,
            rule: "lease-held",
            expected: `held by frameSessionId '${input.frameSessionId}' until ${input.expiresAt.toISOString()}`,
          },
        ],
        remediation: { action: "wait_retry", retryAfter },
      },
    );
  },

  /** Contradiction quarantine: resolve the conflict (scope repair first) before using either party. */
  conflictQuarantined(input: { message: string; claimIds: string[] }) {
    return new DomainError("validation_failed", input.message, {
      law: "VISION:contradiction",
      violations: [{ path: "/members", value: input.claimIds, rule: "conflict-quarantine", expected: input.message }],
      remediation: { action: "resolve_conflict", claimIds: input.claimIds },
    });
  },

  /** The claim declares a minimum evidence strength its best support does not meet. */
  strengthFloorNotMet(input: { message: string; claimId: string; minStrength: string }) {
    return new DomainError("validation_failed", input.message, {
      law: "ADR-0011:evidence-strength",
      violations: [{ path: "/qualityStatus", rule: "min-strength-not-met", expected: input.message }],
      remediation: { action: "raise_strength", claimId: input.claimId, minStrength: input.minStrength },
    });
  },

  /** ADR-0003: trusted knowledge falls only to counter-evidence or supersession. */
  supersessionRequired(input: { message: string; claimId: string; allowed: string[]; value?: unknown }) {
    return new DomainError("validation_failed", input.message, {
      law: "ADR-0003:claim-transition-matrix",
      violations: [
        {
          path: "/qualityStatus",
          ...(input.value !== undefined ? { value: input.value } : {}),
          rule: "claim-transition-matrix",
          expected: input.message,
          allowed: input.allowed,
        },
      ],
      remediation: { action: "supersede_instead", claimId: input.claimId },
    });
  },
};
