// Unit tests for the PII redaction helper and registry lookup.
import { describe, it, expect } from "vitest";
import { redact, hasPii } from "../../src/generated/piiRegistry.js";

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
  it("recurses into nested objects, preserving non-PII keys", () => {
    const input = { outer: { inner: "v" }, n: 1 };
    expect(redact(input)).toEqual({ outer: { inner: "v" }, n: 1 });
  });
});

describe("hasPii", () => {
  it("returns false for every scope when no PII fields are declared", () => {
    expect(hasPii("entity", "Anything")).toBe(false);
    expect(hasPii("command", "Anything")).toBe(false);
    expect(hasPii("query", "Anything")).toBe(false);
    expect(hasPii("event", "Anything")).toBe(false);
  });
});
