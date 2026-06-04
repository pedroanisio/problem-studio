// error taxonomy contract test
import { describe, it, expect } from "vitest";
import { ERROR_TAXONOMY, DomainError } from "../src/generated/errors.js";

describe("error taxonomy", () => {
  it("declares status codes for every entry", () => {
    for (const [name, def] of Object.entries(ERROR_TAXONOMY)) {
      expect(def.status, name).toBeGreaterThanOrEqual(100);
    }
  });
  it("has at least one entry", () => {
    expect(Object.keys(ERROR_TAXONOMY).length).toBeGreaterThan(0);
  });
});

describe("DomainError status/retryable getters", () => {
  it("maps a known class to its taxonomy status and retryable flag", () => {
    const e = new DomainError("version_conflict");
    expect(e.status).toBe(409);
    expect(e.retryable).toBe(true);
  });
  it("reports a non-retryable class", () => {
    expect(new DomainError("validation_failed").retryable).toBe(false);
  });
  it("falls back to 500 / non-retryable for an unknown class", () => {
    const e = new DomainError("not_a_real_class");
    expect(e.status).toBe(500);
    expect(e.retryable).toBe(false);
  });
  it("uses the class name as the default message", () => {
    expect(new DomainError("not_found").message).toBe("not_found");
    expect(new DomainError("not_found", "custom").message).toBe("custom");
  });
});
