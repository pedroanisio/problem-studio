// Defensive-branch coverage for the paper transforms: object-form problem
// target, and ingest of evidence that supports zero / multiple claims.
import { describe, it, expect } from "vitest";
import { composeAcademicPaper } from "../../../src/application/papers/compose.js";
import { ingestAcademicPaper } from "../../../src/application/papers/ingest.js";
import { validateAcademicPaper } from "../../../scripts/validate-academic-paper.js";

describe("paper transform edge cases", () => {
  it("compose uses a structured problem.target as the abstract", () => {
    const { doc } = composeAcademicPaper(
      { problem: { id: "P", title: "T", domain: "d", target: { statement: "the goal" } } },
      { defaultYear: 2000 },
    );
    expect((doc as any).paper.abstract).toBe("the goal");
    expect(validateAcademicPaper(doc).ok).toBe(true); // valid with zero claims
  });

  it("ingest skips evidence that supports no claim and flags multi-claim evidence", () => {
    const doc = {
      paper: { id: "paper-x", title: "X", keywords: ["physics"] },
      claims: [
        { id: "claim-a", kind: "empirical", falsifier: "a concrete counterexample would refute this", statement: "A.", confidence: { level: "high" } },
        { id: "claim-b", kind: "empirical", falsifier: "a concrete counterexample would refute this", statement: "B.", confidence: { level: "high" } },
      ],
      works: [{ id: "work-w", kind: "book", title: "W" }],
      evidence: [
        { id: "evidence-empty", supports: [], kind: "data", summary: "no claim", work: "work-w" },
        { id: "evidence-multi", supports: ["claim-a", "claim-b"], kind: "data", summary: "two claims", work: "work-w" },
      ],
    };
    const { bundle, skipped } = ingestAcademicPaper(doc, { now: "2026-01-01T00:00:00.000Z" });
    expect(bundle.evidence!.map((e) => e.id)).toEqual(["evidence-multi"]); // empty-supports skipped
    expect(bundle.evidence![0].claimId).toBe("claim-a"); // keeps the first of multiple
    expect(skipped.some((s) => s.includes("evidence-empty") && s.includes("supports no claim"))).toBe(true);
    expect(skipped.some((s) => s.includes("evidence-multi") && s.includes("keeps the first"))).toBe(true);
  });
});
