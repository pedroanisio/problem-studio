import { DomainError, type Remediation, type Violation } from "../../generated/errors.js";

export const Errors = {
  validationFailed(message: string, violations: Violation[] = []) {
    return new DomainError("validation_failed", message, {
      violations,
      remediation: { action: "correct_field" },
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

  notFound(message: string) {
    return new DomainError("not_found", message, { remediation: { action: "create_or_fix_id" } });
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

  notImplemented(message: string) {
    return new DomainError("not_implemented", message, { remediation: { action: "abandon" } });
  },

  internalError(message: string) {
    return new DomainError("internal_error", message, { remediation: { action: "escalate" } });
  },
};
