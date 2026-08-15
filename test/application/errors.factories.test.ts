import { describe, expect, it } from "vitest";

import { Errors } from "../../src/application/errors/factories.js";
import { ERROR_REGISTRY, type ErrorClass } from "../../src/generated/errors.js";

const FACTORY_BY_CLASS: Record<ErrorClass, keyof typeof Errors> = {
  validation_failed: "validationFailed",
  reference_not_found: "referenceNotFound",
  not_found: "notFound",
  version_conflict: "versionConflict",
  duplicate_resource: "duplicateResource",
  idempotency_conflict: "idempotencyConflict",
  precondition_failed: "preconditionFailed",
  invalid_state_transition: "invalidStateTransition",
  rate_limited: "rateLimited",
  lease_held: "leaseHeld",
  unauthorized: "unauthorized",
  forbidden: "forbidden",
  external_service_failed: "externalServiceFailed",
  not_implemented: "notImplemented",
  internal_error: "internalError",
};

describe("typed error factories", () => {
  it("provides one named factory for every registry class", () => {
    expect(Object.keys(FACTORY_BY_CLASS).sort()).toEqual(Object.keys(ERROR_REGISTRY).sort());

    for (const factoryName of Object.values(FACTORY_BY_CLASS)) {
      expect(typeof Errors[factoryName], factoryName).toBe("function");
    }
  });

  it("builds duplicate_resource with the required use_existing remediation id", () => {
    const err = Errors.duplicateResource("Fact already exists", "fact-1");

    expect(err.errorClass).toBe("duplicate_resource");
    expect(err.extra.remediation).toEqual({ action: "use_existing", id: "fact-1" });
  });

  it("builds invalid_state_transition with allowed legal transitions", () => {
    const err = Errors.invalidStateTransition("Cannot close from draft", ["open", "abandoned"]);

    expect(err.errorClass).toBe("invalid_state_transition");
    expect(err.extra.remediation).toEqual({ action: "legal_transition", allowed: ["open", "abandoned"] });
  });

  it("builds rate_limited with retryAfter in both places required by the envelope", () => {
    const err = Errors.rateLimited("Too many write attempts", 15);

    expect(err.errorClass).toBe("rate_limited");
    expect(err.extra.retryAfter).toBe(15);
    expect(err.extra.remediation).toEqual({ action: "wait_retry", retryAfter: 15 });
  });
});
