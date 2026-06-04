// Unit tests for the repository serialization boundary. Importing this module
// (which pulls in db.ts WITHOUT the harness's injected pool) also exercises the
// real-Pool construction branch of db.ts. The DB-backed CRUD functions are
// exercised end-to-end through the HTTP harness in the integration suite.
import { describe, it, expect } from "vitest";
import { serializeRow } from "../../src/generated/repos/index.js";

describe("serializeRow", () => {
  it("converts Date columns to ISO-8601 strings", () => {
    const out = serializeRow({ createdAt: new Date("2021-06-01T00:00:00.000Z") });
    expect(out.createdAt).toBe("2021-06-01T00:00:00.000Z");
  });
  it("drops null and undefined columns rather than emitting null", () => {
    const out = serializeRow({ a: 1, b: null as unknown as number, c: undefined });
    expect(out).toEqual({ a: 1 });
    expect("b" in out).toBe(false);
    expect("c" in out).toBe(false);
  });
  it("passes through plain scalar columns unchanged", () => {
    expect(serializeRow({ id: "x", n: 5, ok: true })).toEqual({ id: "x", n: 5, ok: true });
  });
});
