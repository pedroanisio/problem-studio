// FRAME §2.4 closure vocabulary — the Citation schema must accept the full
// closure-query kind set (extends / improves / unifies), validated against the
// citation_kind pgEnum (the CRUD schema reads .enumValues, so this guards the DB
// enum too).
import { describe, it, expect } from "vitest";
import { ENTITIES } from "../../src/application/crud/entities.js";

const citation = ENTITIES.find((e) => e.name === "Citation")!;

describe("Citation closure-query kinds (§2.4)", () => {
  it("accepts extends, improves and unifies", () => {
    for (const kind of ["extends", "improves", "unifies"]) {
      const r = citation.create.safeParse({ problemId: "p1", citingClaimId: "c1", citedWorkId: "w1", kind });
      expect(r.success, kind).toBe(true);
    }
  });

  it("still rejects an unknown kind (closed enum)", () => {
    const r = citation.create.safeParse({ problemId: "p1", citingClaimId: "c1", citedWorkId: "w1", kind: "bogus-kind" });
    expect(r.success).toBe(false);
  });
});
