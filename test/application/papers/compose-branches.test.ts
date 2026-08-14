import { describe, expect, it } from "vitest";

import { composeAcademicPaper } from "../../../src/application/papers/compose.js";
import type { NewModelBundle } from "../../../src/application/papers/types.js";

describe("composeAcademicPaper branch behavior", () => {
  it("covers optional target, references, evidence summaries, and finding fallbacks", () => {
    const bundle: NewModelBundle = {
      problem: {
        id: "P2",
        title: "Branch paper",
        domain: "",
        target: { statement: "structured target text" },
      },
      claims: [
        { id: "H1", statement: "A hypothesis.", kind: "hypothesis", falsifier: "a concrete counterexample would refute this", confidenceScore: 0.42, formalExpression: "H" },
        { id: "C1", statement: "A claim with no confidence.", kind: "interpretive", falsifier: "a concrete counterexample would refute this" },
      ],
      works: [
        { id: "W1", kind: "book", title: "Main work", translationOf: "W2", editionOf: "W2" },
        { id: "W2", kind: "book", title: "Prior work", language: "pt" },
      ],
      quotations: [
        {
          id: "Q1",
          workId: "W1",
          locator: "p.1",
          body: "quoted text",
          bodyLanguage: "en",
          translatedFrom: "Q0",
          omissionsPresent: false,
        },
        { id: "Q2", workId: "MISSING", locator: "p.9", body: "dangling", bodyLanguage: "en" },
      ],
      evidence: [
        { id: "E1", claimId: "H1", workId: "W1", quotationId: "Q1", kind: "citation", extractedText: "extracted summary" },
        { id: "E2", claimId: "H1", kind: "citation" },
      ],
      citations: [
        { id: "CIT1", citedWorkId: "W1", citedQuotationId: "Q1", kind: "cites", citingLocator: "n.1" },
        { id: "CIT2", citedWorkId: "W1", citedQuotationId: "Q2", kind: "cites" },
      ],
      findings: [
        { id: "F1", statement: "No hypothesis link.", outcome: "supports", supportedByEvidence: ["E1", "MISSING"] },
      ],
    };

    const { doc, dropped } = composeAcademicPaper(bundle, { language: "fr" });
    const d = doc as any;

    expect(d.paper.abstract).toBe("structured target text");
    expect(d.paper.language).toBe("fr");
    expect(d.paper.keywords).toBeUndefined();
    expect(d.claims.find((c: any) => c.id === "claim-h1").confidence).toEqual({ score: 0.42 });
    expect(d.claims.find((c: any) => c.id === "claim-c1").confidence).toBeUndefined();
    expect(d.works.find((w: any) => w.id === "work-w1")).toMatchObject({
      translationOf: "work-w2",
      editionOf: "work-w2",
    });
    expect(d.quotations.map((q: any) => q.id)).toEqual(["quote-q1"]);
    expect(d.evidence.find((e: any) => e.id === "evidence-e1")).toMatchObject({
      summary: "extracted summary",
      quotation: "quote-q1",
    });
    expect(d.evidence.find((e: any) => e.id === "evidence-e2")).toMatchObject({
      summary: "citation evidence",
    });
    expect(d.citations.find((c: any) => c.id === "citation-cit1")).toMatchObject({
      citedQuotation: "quote-q1",
      citingLocator: "n.1",
    });
    expect(d.citations.find((c: any) => c.id === "citation-cit2").citedQuotation).toBeUndefined();
    expect(d.findings[0]).toMatchObject({ id: "finding-f1", supportedBy: ["evidence-e1"] });
    expect(d.findings[0].outcome).toBeUndefined();
    expect(dropped).toContain("quotation quote-q2: work 'MISSING' not in bundle — quotation dropped");
  });

  it("omits the abstract when neither description nor target text is available", () => {
    const bundle: NewModelBundle = {
      problem: {
        id: "P3",
        title: "No target text",
        domain: "",
        target: { value: "not a statement" } as any,
      },
    };

    const { doc } = composeAcademicPaper(bundle, { defaultYear: 2026 });
    expect((doc as any).paper.abstract).toBeUndefined();
    expect((doc as any).paper.year).toBe(2026);
  });
});
