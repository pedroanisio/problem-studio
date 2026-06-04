// Unit tests for the pure idempotency helpers (key/scope extraction, canonical
// body hashing, conflict detection). The Postgres-backed remember/previous
// functions are exercised through the HTTP harness in the integration suite.
import { describe, it, expect } from "vitest";
import { readKey, principalScope, hashBody, failOnConflict } from "../../src/generated/middleware/idempotency.js";
import { DomainError } from "../../src/generated/errors.js";

describe("readKey", () => {
  it("returns the Idempotency-Key header when present", () => {
    expect(readKey({ headers: { "idempotency-key": "abc" } } as any)).toBe("abc");
  });
  it("returns undefined when absent or non-string", () => {
    expect(readKey({ headers: {} } as any)).toBeUndefined();
    expect(readKey({ headers: { "idempotency-key": ["x"] } } as any)).toBeUndefined();
  });
});

describe("principalScope", () => {
  it("scopes by subject when present", () => {
    expect(principalScope({ auth: { subject: "u1" } } as any)).toBe("subject:u1");
  });
  it("scopes by api key id when subject is absent", () => {
    expect(principalScope({ auth: { apiKeyId: "k1" } } as any)).toBe("api_key:k1");
  });
  it("falls back to anonymous with no auth", () => {
    expect(principalScope({} as any)).toBe("anonymous");
  });
});

describe("hashBody (canonical serialization)", () => {
  it("is insensitive to object key insertion order", () => {
    expect(hashBody({ a: 1, b: 2 })).toBe(hashBody({ b: 2, a: 1 }));
  });
  it("preserves array order", () => {
    expect(hashBody([1, 2])).not.toBe(hashBody([2, 1]));
  });
  it("hashes a missing body as the empty object", () => {
    expect(hashBody(undefined)).toBe("{}");
    expect(hashBody(null)).toBe("{}");
  });
  it("serializes every primitive branch deterministically", () => {
    expect(hashBody(true)).toBe("true");
    expect(hashBody(false)).toBe("false");
    expect(hashBody(42)).toBe("42");
    expect(hashBody(Infinity)).toBe("null"); // non-finite numbers collapse to null
    expect(hashBody(10n)).toBe("10");
    expect(hashBody("x")).toBe('"x"');
    expect(hashBody(new Date("2020-01-01T00:00:00.000Z"))).toBe('"2020-01-01T00:00:00.000Z"');
  });
  it("serializes nested structures with sorted keys", () => {
    expect(hashBody({ z: [1, { y: 2, x: 3 }], a: "s" })).toBe('{"a":"s","z":[1,{"x":3,"y":2}]}');
  });
  it("handles symbol and function values via their tagged forms", () => {
    expect(hashBody({ s: Symbol("tag") })).toContain("__symbol__:tag");
    expect(hashBody({ f: function named() {} })).toContain("__function__:named");
    expect(hashBody({ f: () => 1 })).toContain("__function__:");
  });
});

describe("failOnConflict", () => {
  it("passes when the body hash matches the remembered outcome", () => {
    expect(() => failOnConflict({ bodyHash: "h" }, "h", "idempotency_conflict")).not.toThrow();
  });
  it("throws the declared dedup class on a body-hash mismatch", () => {
    try {
      failOnConflict({ bodyHash: "h1" }, "h2", "idempotency_conflict");
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).errorClass).toBe("idempotency_conflict");
      expect((e as DomainError).status).toBe(409);
    }
  });
});
