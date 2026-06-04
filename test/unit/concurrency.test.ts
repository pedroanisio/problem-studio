// Unit tests for optimistic-concurrency header helpers (readIfMatch / writeETag
// / ensureMatch). Pure functions over a faked Fastify request/reply — no I/O.
import { describe, it, expect } from "vitest";
import { readIfMatch, writeETag, ensureMatch } from "../../src/generated/middleware/concurrency.js";
import { DomainError } from "../../src/generated/errors.js";

function reqWith(ifMatch?: string): any {
  return { headers: ifMatch === undefined ? {} : { "if-match": ifMatch } };
}

describe("readIfMatch", () => {
  it("returns undefined when the header is absent", () => {
    expect(readIfMatch(reqWith())).toBeUndefined();
  });
  it("returns undefined when the header is an empty string", () => {
    expect(readIfMatch(reqWith(""))).toBeUndefined();
  });
  it("parses a bare integer ETag", () => {
    expect(readIfMatch(reqWith("5"))).toBe(5);
  });
  it("parses a strong quoted ETag", () => {
    expect(readIfMatch(reqWith('"7"'))).toBe(7);
  });
  it("parses a weak ETag", () => {
    expect(readIfMatch(reqWith('W/"9"'))).toBe(9);
  });
  it("throws precondition_failed on a malformed ETag", () => {
    expect(() => readIfMatch(reqWith("not-a-number"))).toThrow(DomainError);
    try {
      readIfMatch(reqWith("abc"));
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("precondition_failed");
    }
  });
  it("treats a non-string header value as absent", () => {
    expect(readIfMatch({ headers: { "if-match": ["5"] } } as any)).toBeUndefined();
  });
});

describe("writeETag", () => {
  it("sets a quoted ETag header from the row version", () => {
    const calls: Array<[string, string]> = [];
    const reply: any = { header: (n: string, v: string) => { calls.push([n, v]); } };
    writeETag(reply, 3);
    expect(calls).toEqual([["ETag", '"3"']]);
  });
});

describe("ensureMatch", () => {
  it("passes when no version was provided (unconditional update)", () => {
    expect(() => ensureMatch(undefined, 4)).not.toThrow();
  });
  it("passes when the provided version equals the row version", () => {
    expect(() => ensureMatch(4, 4)).not.toThrow();
  });
  it("throws version_conflict on mismatch", () => {
    try {
      ensureMatch(2, 4);
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).errorClass).toBe("version_conflict");
      expect((e as DomainError).status).toBe(409);
    }
  });
});
