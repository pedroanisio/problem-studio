// Unit tests for the PII redaction helper and registry lookup.
import { describe, it, expect } from "vitest";
import {
  PII_FIELD_NAMES,
  PII_FIELDS_BY_ENTITY,
  redact,
  hasPii,
} from "../../src/generated/piiRegistry.js";

describe("redact", () => {
  it("returns null and undefined unchanged", () => {
    expect(redact(null)).toBeNull();
    expect(redact(undefined)).toBeUndefined();
  });
  it("returns primitives unchanged", () => {
    expect(redact("plain")).toBe("plain");
    expect(redact(42)).toBe(42);
    expect(redact(true)).toBe(true);
  });
  it("walks arrays elementwise without mutating the input", () => {
    const input = [{ a: 1 }, { b: 2 }];
    const out = redact(input);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });
  it("recurses into nested objects and masks registered PII keys", () => {
    const input = {
      outer: {
        inner: "v",
        email: "ada@example.com",
        credentials: { token: "secret" },
      },
      agents: [
        { organization: "Lab", notes: "private note" },
      ],
      n: 1,
    };
    const out = redact(input);
    expect(out).toEqual({
      outer: {
        inner: "v",
        email: "[REDACTED]",
        credentials: "[REDACTED]",
      },
      agents: [
        { organization: "[REDACTED]", notes: "[REDACTED]" },
      ],
      n: 1,
    });
    expect(input.outer.email).toBe("ada@example.com");
  });
});

describe("hasPii", () => {
  it("declares the Agent PII fields named by the frame_core schema", () => {
    expect(PII_FIELDS_BY_ENTITY.Agent).toEqual(["email", "organization", "credentials", "notes"]);
    expect(PII_FIELD_NAMES).toEqual(["email", "organization", "credentials", "notes"]);
    expect(hasPii("entity", "Agent")).toBe(true);
  });

  it("returns false for scopes without declared PII fields", () => {
    expect(hasPii("entity", "Problem")).toBe(false);
    expect(hasPii("command", "Anything")).toBe(false);
    expect(hasPii("query", "Anything")).toBe(false);
    expect(hasPii("event", "Anything")).toBe(false);
  });
});
