// Unit tests for the FRAME Phase 1 RDF/Turtle serializer (pure, no DB).
import { describe, it, expect } from "vitest";
import { toTurtle, type RdfBundle } from "../../src/application/rdf/export.js";

const base: RdfBundle = {
  problem: { id: "p1", title: "Relativity", domain: "physics", target: "explain gravity" },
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

describe("toTurtle", () => {
  it("emits prefixes and the problem node", () => {
    const ttl = toTurtle(base);
    expect(ttl).toContain("@prefix ap:");
    expect(ttl).toContain("@prefix owl:");
    expect(ttl).toContain("<https://frame.local/problem/p1> a ap:Problem ;");
    expect(ttl).toContain('ap:title "Relativity"');
  });

  it("projects a claim triple to ap:about / ap:measuredProperty and links the agent", () => {
    const ttl = toTurtle({
      ...base,
      claims: [{ id: "c1", statement: "Light is constant.", kind: "postulate", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "asserted", subject: "light", predicate: "velocity", object: "c", agentId: "a1" }],
    });
    expect(ttl).toContain("<https://frame.local/claim/c1> a ap:Claim ;");
    expect(ttl).toContain("ap:about <https://frame.local/entity/light>");
    expect(ttl).toContain("ap:measuredProperty <https://frame.local/property/velocity>");
    expect(ttl).toContain("ap:assertedBy <https://frame.local/agent/a1>");
    expect(ttl).toContain('ap:object "c"');
  });

  it("emits curated equivalences as owl:sameAs / owl:equivalentProperty, normalized", () => {
    const ttl = toTurtle({
      ...base,
      entityEquivalences: [{ entityA: "Light", entityB: "speed of light", confidence: 0.9 }],
      propertyEquivalences: [{ propertyA: "velocity", propertyB: "constancy", confidence: null }],
    });
    // labels are canonicalized (lowercase, ws-collapsed) before minting IRIs
    expect(ttl).toContain("<https://frame.local/entity/light> owl:sameAs <https://frame.local/entity/speed%20of%20light> .");
    expect(ttl).toContain("<https://frame.local/property/velocity> owl:equivalentProperty <https://frame.local/property/constancy> .");
  });

  it("escapes string literals (quotes / newlines)", () => {
    const ttl = toTurtle({ ...base, claims: [{ id: "c1", statement: 'He said "hi"\nthen left', kind: "empirical", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "asserted" }] });
    expect(ttl).toContain('\\"hi\\"');
    expect(ttl).toContain("\\n");
  });

  it("serializes facts, works, citations, evidence and findings", () => {
    const ttl = toTurtle({
      ...base,
      facts: [{ id: "f1", statement: "Two plus two is four.", kind: "definitional", falsifier: "a concrete counterexample would refute this", truthValue: "true", subject: "sum", predicate: "equality" }],
      works: [{ id: "w1", kind: "book", title: "Principia", year: 1687, doi: "10.1/x" }],
      citations: [{ id: "ci1", citingClaimId: "c1", citedWorkId: "w1", kind: "extends", rationale: "weak-field limit" }],
      evidence: [{ id: "e1", claimId: "c1", workId: "w1", supports: true, kind: "citation" }],
      findings: [{ id: "fi1", statement: "Eclipse confirmed deflection.", testsHypothesisId: "c1", outcome: "supports" }],
    });
    expect(ttl).toContain("<https://frame.local/fact/f1> a ap:Fact ;");
    expect(ttl).toContain('ap:truthValue "true"');
    expect(ttl).toContain("<https://frame.local/work/w1> a ap:Work ;");
    expect(ttl).toContain('ap:year "1687"^^xsd:integer');
    expect(ttl).toContain("<https://frame.local/citation/ci1> a ap:Citation ;");
    expect(ttl).toContain("ap:citingClaimId <https://frame.local/claim/c1>");
    expect(ttl).toContain("ap:supports true");
    expect(ttl).toContain("<https://frame.local/finding/fi1> a ap:Finding ;");
    expect(ttl).toContain("ap:outcome \"supports\"");
  });

  it("is deterministic (same bundle → identical output)", () => {
    const b = { ...base, claims: [{ id: "c1", statement: "A.", kind: "empirical", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "asserted" }] };
    expect(toTurtle(b)).toBe(toTurtle(b));
  });
});

// Group-A regression: referential integrity + lost fields in the RDF mirror.
// (review of the book-ramsey export — work/null sentinel, dangling agents,
// dropped evidence tiers, missing problem verdict.)
describe("toTurtle — group-A defects", () => {
  it("A1: omits ap:workId for evidence with no source work (no work/null sentinel)", () => {
    const ttl = toTurtle({
      ...base,
      evidence: [{ id: "e1", claimId: "c1", workId: null, supports: true, kind: "computation", evidenceType: "E:CMP" }],
    });
    expect(ttl).toContain("<https://frame.local/evidence/e1> a ap:Evidence ;");
    expect(ttl).not.toContain("work/null");
    expect(ttl).not.toContain("ap:workId"); // the only evidence has no work
  });

  it("A1: still emits ap:workId when a source work is present", () => {
    const ttl = toTurtle({
      ...base,
      evidence: [{ id: "e1", claimId: "c1", workId: "w1", supports: true, kind: "citation", evidenceType: "E:REF" }],
    });
    expect(ttl).toContain("ap:workId <https://frame.local/work/w1>");
  });

  it("A2: declares an ap:Agent node with a label for each referenced agent", () => {
    const ttl = toTurtle({
      ...base,
      agents: [{ id: "a1", name: "Claude Opus 4.8", type: "ai_model" }],
      claims: [{ id: "c1", statement: "A.", kind: "empirical", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "assumed", agentId: "a1" }],
    });
    expect(ttl).toContain("@prefix rdfs:");
    expect(ttl).toContain("<https://frame.local/agent/a1> a ap:Agent ;");
    expect(ttl).toContain('rdfs:label "Claude Opus 4.8"');
    expect(ttl).toContain('ap:agentType "ai_model"');
    // and the claim still links to it (no dangling reference)
    expect(ttl).toContain("ap:assertedBy <https://frame.local/agent/a1>");
  });

  it("A3: preserves the evidence strength tier (ap:evidenceType)", () => {
    const ttl = toTurtle({
      ...base,
      evidence: [{ id: "e1", claimId: "c1", workId: null, supports: true, kind: "computation", evidenceType: "E:CMP" }],
    });
    expect(ttl).toContain('ap:evidenceType "E:CMP"');
  });

  it("A4: emits the problem verdict and derived confidence on the Problem node", () => {
    const ttl = toTurtle({
      ...base,
      problem: { ...base.problem, problemVerdict: "V:OPN", verdictConfidence: "1.00" },
    });
    expect(ttl).toContain('ap:problemVerdict "V:OPN"');
    expect(ttl).toContain('ap:verdictConfidence "1.00"^^xsd:decimal');
  });
});
