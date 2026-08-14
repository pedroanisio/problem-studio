// WRITE PATH: compose a frame_core bundle into an academic-paper document and
// assert the output actually validates against RefinedAcademicPaperSchema
// (PALS's Law — the projection verifies its own output). Also exercises the
// referential-prune and lifecycle-downgrade branches.
import { describe, it, expect } from "vitest";
import { composeAcademicPaper } from "../../../src/application/papers/compose.js";
import type { NewModelBundle } from "../../../src/application/papers/types.js";
import { validateAcademicPaper } from "../../../scripts/validate-academic-paper.js";

const bundle: NewModelBundle = {
  problem: { id: "P1", title: "Reaction kinetics", domain: "chemistry", target: "rate law?" },
  claims: [
    { id: "C1", statement: "Rate doubles per 10C.", kind: "hypothesis", falsifier: "a concrete counterexample would refute this", confidenceLevel: "high", confidenceScore: "0.90" },
    { id: "C2", statement: "Old rate model.", kind: "interpretive", falsifier: "a concrete counterexample would refute this", confidenceLevel: "moderate", lifecycleStatus: "superseded", supersededBy: "C1" },
    { id: "C3", statement: "Dangling supersede.", kind: "interpretive", falsifier: "a concrete counterexample would refute this", confidenceLevel: "low", lifecycleStatus: "superseded", supersededBy: "NOPE" },
  ],
  works: [{ id: "W1", kind: "journal-article", title: "Kinetics 1900", year: 1900 }],
  quotations: [{ id: "Q1", workId: "W1", locator: "p.3", body: "rate increases with temperature", bodyLanguage: "en" }],
  evidence: [
    { id: "E1", claimId: "C1", workId: "W1", quotationId: "Q1", kind: "experiment", note: "Ran it three times." },
    { id: "E2", claimId: "GHOST", workId: "W1", kind: "data", note: "orphaned" },
  ],
  citations: [
    { id: "CIT1", citingClaimId: "C1", citedWorkId: "W1", kind: "extends", rationale: "Builds on it." },
    { id: "CIT2", citingClaimId: "C1", citedWorkId: "GHOST", kind: "refutes" },
  ],
  findings: [
    { id: "F1", statement: "Confirmed.", testsHypothesisId: "C1", outcome: "supports", supportedByEvidence: ["E1"] },
    { id: "F2", statement: "Tests a non-hypothesis.", testsHypothesisId: "C2", outcome: "inconclusive" },
  ],
};

describe("composeAcademicPaper (write path)", () => {
  const { doc, dropped } = composeAcademicPaper(bundle, { defaultYear: 1905 });

  it("produces a document that validates against RefinedAcademicPaperSchema", () => {
    const report = validateAcademicPaper(doc);
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("reprefixes ids and attaches claims to a synthetic section", () => {
    const d = doc as any;
    expect(d.paper.id).toBe("paper-p1");
    expect(d.claims[0].id).toBe("claim-c1");
    expect(d.claims[0].section).toBe("section-body");
    expect(d.sections[0].id).toBe("section-body");
    expect(d.claims[0].confidence).toEqual({ level: "high", score: 0.9 });
  });

  it("prunes dangling references and downgrades an unresolvable supersede", () => {
    const d = doc as any;
    expect(d.evidence.map((e: any) => e.id)).toEqual(["evidence-e1"]); // E2 (ghost claim) dropped
    expect(d.citations.map((c: any) => c.id)).toEqual(["citation-cit1"]); // CIT2 (ghost work) dropped
    const c3 = d.claims.find((c: any) => c.id === "claim-c3");
    expect(c3.lifecycleStatus).toBe("asserted"); // downgraded, supersededBy absent
    expect(c3.supersededBy).toBeUndefined();
    expect(dropped.length).toBeGreaterThanOrEqual(3);
  });

  it("maps a frame_core-only evidence kind to the nearest academic kind", () => {
    const d = doc as any;
    expect(d.evidence[0].kind).toBe("data"); // 'experiment' → 'data'
  });

  it("keeps a finding that tests a hypothesis, drops one that does not", () => {
    const d = doc as any;
    const f1 = d.findings.find((f: any) => f.id === "finding-f1");
    expect(f1.testsHypothesis).toBe("claim-c1"); // C1 is kind 'hypothesis'
    const f2 = d.findings.find((f: any) => f.id === "finding-f2");
    expect(f2.testsHypothesis).toBeUndefined(); // C2 is interpretive → reference dropped
    expect(dropped.some((m) => m.includes("finding-f2") && m.includes("not a hypothesis"))).toBe(true);
  });
});
