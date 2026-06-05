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
};
