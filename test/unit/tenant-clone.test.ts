// TDD (red) — ADR-0019 Layer 1: the pure half of the tenant workspace clone.
// A guided demo hands every visitor a REAL, writable workspace, which means
// copying a template tenant's graph into a fresh tenant. Two things must be
// right or the copy is silently wrong: the insert ORDER (a child row cannot
// precede its parent past a live FK) and the id REMAPPING (a copied row that
// still points at the template's ids is a cross-tenant reference — exactly
// the leak tenancy exists to prevent).
//
// Remapping is driven by the SCHEMA's declared foreign keys, never by value
// sniffing: a prose field that happens to contain an id string is data, not a
// reference, and must survive a clone byte-identical.
import { describe, expect, it } from "vitest";
import { pgTable, text } from "drizzle-orm/pg-core";

import { cloneOrder, referenceColumns, remapRow, selfReferencingColumns } from "../../src/domain/tenant-clone.js";
import { agents, claims, evidence, justificationSets, problems, proposedTrials } from "../../src/generated/db/schema.js";

describe("cloneOrder", () => {
  it("places every parent before its children (FK-safe insert order)", () => {
    const order = cloneOrder([evidence, claims, problems, agents]);
    expect(order.indexOf("problems")).toBeLessThan(order.indexOf("claims"));
    expect(order.indexOf("agents")).toBeLessThan(order.indexOf("claims"));
    expect(order.indexOf("claims")).toBeLessThan(order.indexOf("evidence"));
  });

  it("is total over the input and never drops or duplicates a table", () => {
    const input = [evidence, claims, problems, agents, justificationSets];
    const order = cloneOrder(input);
    expect(order).toHaveLength(input.length);
    expect(new Set(order).size).toBe(input.length);
  });

  it("tolerates a self-referencing table (claims.supersededBy) without looping", () => {
    // A self-edge must not make the table depend on itself for ordering — it
    // is resolved by the second pass, not by the sort.
    expect(() => cloneOrder([claims, problems, agents])).not.toThrow();
    expect(cloneOrder([claims, problems, agents])).toContain("claims");
  });
});

describe("schema-derived column sets", () => {
  it("selfReferencingColumns finds FKs pointing back at the same table", () => {
    expect(selfReferencingColumns(claims)).toContain("supersededBy");
    expect(selfReferencingColumns(problems)).toEqual([]);
  });

  it("referenceColumns lists declared FK columns and EXCLUDES tenantId", () => {
    const cols = referenceColumns(claims);
    expect(cols).toContain("problemId");
    expect(cols).toContain("agentId");
    // tenantId is set to the TARGET tenant, never remapped as a graph edge.
    expect(cols).not.toContain("tenantId");
  });
});

describe("remapRow", () => {
  const idMap = new Map([
    ["old-problem", "new-problem"],
    ["old-claim-a", "new-claim-a"],
    ["old-claim-b", "new-claim-b"],
  ]);
  const opts = (over: Partial<{ referenceColumns: string[]; selfReferenceColumns: string[] }> = {}) => ({
    referenceColumns: ["problemId", "agentId", "workId", "members", "supersededBy"],
    selfReferenceColumns: [],
    ...over,
  });

  it("remaps the row's own id and its scalar references", () => {
    const out = remapRow({ id: "old-claim-a", problemId: "old-problem", statement: "s" }, idMap, opts());
    expect(out.id).toBe("new-claim-a");
    expect(out.problemId).toBe("new-problem");
  });

  it("remaps id ARRAYS element-wise (justification-set members, defeats, blockedBy)", () => {
    const out = remapRow({ id: "old-claim-a", members: ["old-claim-a", "old-claim-b"] }, idMap, opts());
    expect(out.members).toEqual(["new-claim-a", "new-claim-b"]);
  });

  it("never rewrites a NON-reference column, even when it contains an id verbatim", () => {
    const out = remapRow(
      { id: "old-claim-a", statement: "old-claim-b", count: 3, flag: true, when: null },
      idMap,
      opts(),
    );
    expect(out.statement).toBe("old-claim-b");
    expect(out.count).toBe(3);
    expect(out.flag).toBe(true);
    expect(out.when).toBeNull();
  });

  it("NULLs self-referencing columns on the first pass (the second pass restores them)", () => {
    const out = remapRow({ id: "old-claim-a", supersededBy: "old-claim-b" }, idMap, opts({ selfReferenceColumns: ["supersededBy"] }));
    expect(out.supersededBy).toBeNull();
  });

  it("drops an out-of-scope reference rather than leaving it pointed at the template", () => {
    const out = remapRow({ id: "old-claim-a", workId: "work-outside-the-clone" }, idMap, opts());
    expect(out.workId).toBeNull();
  });
});

describe("cloneOrder — the pathological case", () => {
  it("degrades to a deterministic tail when two tables reference EACH OTHER", () => {
    // No such cycle exists in the schema today; the guarantee is that a future
    // one cannot hang the clone. Ordering stops being sufficient, so the
    // database's own constraints (and the second pass) become the authority.
    const alpha: any = pgTable("alpha_cycle", {
      id: text("id").primaryKey(),
      betaId: text("beta_id").references((): any => beta.id),
    });
    const beta: any = pgTable("beta_cycle", {
      id: text("id").primaryKey(),
      alphaId: text("alpha_id").references((): any => alpha.id),
    });
    const order = cloneOrder([beta, alpha]);
    expect(order).toEqual(["alpha_cycle", "beta_cycle"]);
    expect(cloneOrder([alpha, beta])).toEqual(order); // input order cannot change the plan
  });
});

describe("remapRow — mixed arrays", () => {
  it("leaves non-string array elements alone while remapping the id ones", () => {
    const idMap = new Map([["a", "A"]]);
    const out = remapRow({ id: "x", members: ["a", 7, true] }, idMap, {
      referenceColumns: ["members"],
      selfReferenceColumns: [],
    });
    expect(out.members).toEqual(["A", 7, true]);
  });
});

describe("composite foreign keys (regression: live 500 at v7.4.0)", () => {
  it("remaps only the IDENTITY half; a natural key travels verbatim", () => {
    // proposed_trials(problem_id, direction_id) -> directions(problem_id,
    // direction_id). `direction_id` is a within-problem label like "D-1": no
    // id-map entry exists for it, so remapping would null a NOT NULL column
    // and abort the clone. The pair still resolves because problem_id is
    // remapped and directions travel with the same labels.
    const cols = referenceColumns(proposedTrials);
    expect(cols).toContain("problemId");
    expect(cols).not.toContain("directionId");
  });
});
