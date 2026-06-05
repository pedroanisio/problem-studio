import { describe, expect, it } from "vitest";

import { toTurtle, type RdfBundle } from "../../src/application/rdf/export.js";

const base: RdfBundle = {
  problem: { id: "p 1", title: "T", domain: "d", target: "t", description: "line\tone" },
  claims: [],
  facts: [],
  works: [],
  citations: [],
  evidence: [],
  findings: [],
  agents: [],
  entityEquivalences: [],
  propertyEquivalences: [],
};

describe("toTurtle branch behavior", () => {
  it("emits optional problem description and path-escapes IRI ids", () => {
    const ttl = toTurtle(base);
    expect(ttl).toContain("<https://frame.local/problem/p%201> a ap:Problem");
    expect(ttl).toContain('ap:target "t" ;');
    expect(ttl).toContain('ap:description "line\\tone" .');
  });

  it("terminates optional work fields for no-year, year-only, and doi-only works", () => {
    const ttl = toTurtle({
      ...base,
      works: [
        { id: "book", kind: "book", title: "No extras" },
        { id: "year", kind: "paper", title: "Year only", year: 2026 },
        { id: "doi", kind: "paper", title: "Doi only", doi: "10/x" },
      ],
    });
    expect(ttl).toContain('ap:workKind "book" .');
    expect(ttl).toContain('ap:year "2026"^^xsd:integer .');
    expect(ttl).toContain('ap:doi "10/x" .');
  });

  it("serializes false evidence and finding variants without optional tails", () => {
    const ttl = toTurtle({
      ...base,
      citations: [{ id: "c-no-rationale", citingClaimId: "claim 1", citedWorkId: "work 1", kind: "cites" }],
      evidence: [{ id: "e-false", claimId: "claim 1", workId: "work 1", supports: false, kind: "counterexample" }],
      findings: [
        { id: "finding-basic", statement: "Only a statement." },
        { id: "finding-link", statement: "Links only.", testsHypothesisId: "claim 1" },
      ],
    });
    expect(ttl).toContain('ap:kind "cites" .');
    expect(ttl).toContain("ap:supports false ;");
    expect(ttl).toContain('ap:statement "Only a statement." .');
    expect(ttl).toContain("ap:testsHypothesisId <https://frame.local/claim/claim%201> .");
  });
});
