// Unit tests for the RBAC layer: the hoisted CEL runtime helpers, every
// role predicate (allow + deny), and the authorize() gate across all of its
// scheme-combinator and predicate branches.
import { describe, it, expect, afterEach } from "vitest";
import {
  CEL_RUNTIME,
  POLICIES,
  ROLE_PREDICATES,
  authorize,
} from "../../src/generated/middleware/rbac.js";
import { DomainError } from "../../src/generated/errors.js";

const isEven = (x: any) => x % 2 === 0;

describe("CEL_RUNTIME helpers", () => {
  it("get reads a key or yields undefined on null/undefined receiver", () => {
    expect(CEL_RUNTIME.get({ k: 1 }, "k")).toBe(1);
    expect(CEL_RUNTIME.get(null, "k")).toBeUndefined();
  });
  it("has walks a path and reports presence", () => {
    expect(CEL_RUNTIME.has({ a: { b: 1 } }, ["a", "b"])).toBe(true);
    expect(CEL_RUNTIME.has({ a: 1 }, ["a", "b"])).toBe(false); // a is not an object
    expect(CEL_RUNTIME.has({}, ["x"])).toBe(false); // missing segment
    expect(CEL_RUNTIME.has({ a: { b: undefined } }, ["a", "b"])).toBe(false); // present but undefined
  });
  it("in tests membership over arrays and object keys", () => {
    expect(CEL_RUNTIME.in(1, [1, 2])).toBe(true);
    expect(CEL_RUNTIME.in(3, [1, 2])).toBe(false);
    expect(CEL_RUNTIME.in("k", { k: 1 })).toBe(true);
    expect(CEL_RUNTIME.in(1, 5)).toBe(false); // scalar collection
  });
  it("size measures strings, arrays, objects, and null", () => {
    expect(CEL_RUNTIME.size(null)).toBe(0);
    expect(CEL_RUNTIME.size("ab")).toBe(2);
    expect(CEL_RUNTIME.size([1, 2, 3])).toBe(3);
    expect(CEL_RUNTIME.size({ a: 1 })).toBe(1);
    expect(CEL_RUNTIME.size(5)).toBe(0);
  });
  it("contains works for string/array/object/scalar receivers", () => {
    expect(CEL_RUNTIME.contains("abc", "b")).toBe(true);
    expect(CEL_RUNTIME.contains("abc", 1)).toBe(false); // needle not a string
    expect(CEL_RUNTIME.contains([1, 2], 2)).toBe(true);
    expect(CEL_RUNTIME.contains({ a: 1 }, "a")).toBe(true);
    expect(CEL_RUNTIME.contains(5, 1)).toBe(false);
  });
  it("startsWith / endsWith require two strings", () => {
    expect(CEL_RUNTIME.startsWith("abc", "a")).toBe(true);
    expect(CEL_RUNTIME.startsWith(1, "a")).toBe(false);
    expect(CEL_RUNTIME.endsWith("abc", "c")).toBe(true);
    expect(CEL_RUNTIME.endsWith(1, "c")).toBe(false);
  });
  it("matches compiles a regex and is safe on bad input", () => {
    expect(CEL_RUNTIME.matches("abc", "^a")).toBe(true);
    expect(CEL_RUNTIME.matches("abc", "[")).toBe(false); // invalid regex → caught
    expect(CEL_RUNTIME.matches(1, "a")).toBe(false); // non-string subject
  });
  it("strLower / strUpper pass non-strings through unchanged", () => {
    expect(CEL_RUNTIME.strLower("AB")).toBe("ab");
    expect(CEL_RUNTIME.strLower(5)).toBe(5);
    expect(CEL_RUNTIME.strUpper("ab")).toBe("AB");
    expect(CEL_RUNTIME.strUpper(5)).toBe(5);
  });
  it("listAll is vacuously true for non-lists", () => {
    expect(CEL_RUNTIME.listAll([2, 4], isEven)).toBe(true);
    expect(CEL_RUNTIME.listAll([1, 2], isEven)).toBe(false);
    expect(CEL_RUNTIME.listAll("nope", isEven)).toBe(true);
  });
  it("listExists / listExistsOne enforce existence semantics", () => {
    expect(CEL_RUNTIME.listExists([1, 2], isEven)).toBe(true);
    expect(CEL_RUNTIME.listExists([1, 3], isEven)).toBe(false);
    expect(CEL_RUNTIME.listExists("nope", isEven)).toBe(false);
    expect(CEL_RUNTIME.listExistsOne([1, 2], isEven)).toBe(true); // exactly one
    expect(CEL_RUNTIME.listExistsOne([2, 4], isEven)).toBe(false); // more than one
    expect(CEL_RUNTIME.listExistsOne([1, 3], isEven)).toBe(false); // none
    expect(CEL_RUNTIME.listExistsOne("nope", isEven)).toBe(false);
  });
  it("listFilter / listMap return [] for non-lists", () => {
    expect(CEL_RUNTIME.listFilter([1, 2, 3], isEven)).toEqual([2]);
    expect(CEL_RUNTIME.listFilter("nope", isEven)).toEqual([]);
    expect(CEL_RUNTIME.listMap([1, 2], (x) => x * 2)).toEqual([2, 4]);
    expect(CEL_RUNTIME.listMap("nope", (x) => x)).toEqual([]);
  });
});

describe("ROLE_PREDICATES", () => {
  const writerOps = [
    "CreateProblem", "VerifyClaim", "CreateStudio", "CommitSession", "ProposeClaim",
    "SubmitClaimForVerification", "ContestClaim", "RefuteClaim", "SupersedeClaim",
    "RetractClaim", "AskQuestion", "ResolveQuestion", "CreateFact", "CreateSource",
  ];
  const readerOps = [
    "GetProblem", "GetClaim", "ListClaimsForProblem", "ListStudiosForProblem",
    "GetFact", "ListFactsForProblem", "GetSource", "ListSourcesForProblem",
  ];

  it.each(writerOps)("%s allows researcher and admin, denies viewer", (op) => {
    const pred = ROLE_PREDICATES[op];
    expect(pred({ subject: { roles: ["researcher"] } })).toBe(true);
    expect(pred({ subject: { roles: ["admin"] } })).toBe(true);
    expect(pred({ subject: { roles: ["viewer"] } })).toBe(false);
    expect(pred({ subject: { roles: [] } })).toBe(false);
  });

  it.each(readerOps)("%s additionally allows viewer", (op) => {
    const pred = ROLE_PREDICATES[op];
    expect(pred({ subject: { roles: ["viewer"] } })).toBe(true);
    expect(pred({ subject: { roles: ["researcher"] } })).toBe(true);
    expect(pred({ subject: { roles: ["admin"] } })).toBe(true);
    expect(pred({ subject: { roles: ["nobody"] } })).toBe(false);
  });
});

describe("authorize", () => {
  const TEMP_ALL_OF = "__test_all_of";
  afterEach(() => { delete POLICIES[TEMP_ALL_OF]; });

  function req(auth: any, body?: any): any {
    return { auth, body };
  }

  it("is a no-op for an ungated operation", () => {
    expect(() => authorize(req({ schemes: ["bearerAuth"] }), "NoSuchOp")).not.toThrow();
  });

  it("throws unauthorized when no auth context is attached", () => {
    try {
      authorize({} as any, "CreateProblem");
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("unauthorized");
    }
  });

  it("one_of: passes when a declared scheme is present", () => {
    expect(() => authorize(
      req({ schemes: ["bearerAuth"], roles: ["researcher"] }),
      "CreateProblem",
    )).not.toThrow();
  });

  it("one_of: throws forbidden when no declared scheme is present", () => {
    try {
      authorize(req({ schemes: ["other"], roles: ["researcher"] }), "CreateProblem");
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("forbidden");
    }
  });

  it("falls back to the single scheme when schemes is not an array", () => {
    expect(() => authorize(
      req({ scheme: "bearerAuth", roles: ["researcher"] }),
      "CreateProblem",
    )).not.toThrow();
  });

  it("all_of: passes when every declared scheme is present", () => {
    POLICIES[TEMP_ALL_OF] = { schemes: ["a", "b"], combinator: "all_of" };
    expect(() => authorize(req({ schemes: ["a", "b"] }), TEMP_ALL_OF)).not.toThrow();
  });

  it("all_of: throws forbidden when a declared scheme is missing", () => {
    POLICIES[TEMP_ALL_OF] = { schemes: ["a", "b"], combinator: "all_of" };
    try {
      authorize(req({ schemes: ["a"] }), TEMP_ALL_OF);
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("forbidden");
    }
  });

  it("predicate: throws forbidden when the subject's role is insufficient", () => {
    try {
      authorize(req({ schemes: ["bearerAuth"], roles: ["viewer"] }), "CreateProblem");
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("forbidden");
    }
  });

  it("predicate: derives roles from a single role claim when roles[] is absent", () => {
    expect(() => authorize(
      req({ schemes: ["bearerAuth"], role: "admin" }),
      "CreateProblem",
    )).not.toThrow();
  });
});
