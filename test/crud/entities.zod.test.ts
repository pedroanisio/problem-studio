// Validation-contract tests for the frame_core CRUD request schemas.
// Deterministic, no DB: exercises the Zod layer that guards every write
// (PALS's LAW — untrusted input is rejected before persistence).
import { describe, expect, it } from "vitest";
import { ENTITIES } from "../../src/application/crud/entities.js";

function entity(name: string) {
  const e = ENTITIES.find((x) => x.name === name);
  if (!e) throw new Error(`entity ${name} not found`);
  return e;
}

describe("entity registry", () => {
  it("registers all 21 frame_core/FRAME entities with create + update schemas", () => {
    expect(ENTITIES).toHaveLength(21);
    for (const e of ENTITIES) {
      expect(e.create, e.name).toBeDefined();
      expect(e.update, e.name).toBeDefined();
      expect(e.resource, e.name).toMatch(/^[a-z][a-z-]*$/);
    }
  });

  it("resources are unique", () => {
    const set = new Set(ENTITIES.map((e) => e.resource));
    expect(set.size).toBe(ENTITIES.length);
  });
});

describe("Agent schema", () => {
  const { create } = entity("Agent");
  it("accepts a valid human agent", () => {
    const r = create.safeParse({
      type: "human",
      name: "Ada",
      email: "ada@example.com",
      firstSeen: "2026-06-01T00:00:00Z",
      lastSeen: "2026-06-02T00:00:00Z",
    });
    expect(r.success).toBe(true);
  });
  it("rejects an unknown agent type (closed enum)", () => {
    const r = create.safeParse({
      type: "robot",
      name: "X",
      firstSeen: "2026-06-01T00:00:00Z",
      lastSeen: "2026-06-01T00:00:00Z",
    });
    expect(r.success).toBe(false);
  });
  it("rejects out-of-range trustScore", () => {
    const r = create.safeParse({
      type: "ai_model",
      name: "m",
      trustScore: 1.5,
      firstSeen: "2026-06-01T00:00:00Z",
      lastSeen: "2026-06-01T00:00:00Z",
    });
    expect(r.success).toBe(false);
  });
  it("rejects unknown keys (strict)", () => {
    const r = create.safeParse({
      type: "human",
      name: "Ada",
      firstSeen: "2026-06-01T00:00:00Z",
      lastSeen: "2026-06-01T00:00:00Z",
      bogus: 1,
    });
    expect(r.success).toBe(false);
  });
});

describe("Claim schema — confidence + supersession invariants", () => {
  const { create } = entity("Claim");
  const baseValid = {
    problemId: "p1",
    agentId: "a1",
    statement: "X holds",
    domainContext: "physics",
    kind: "empirical",
    confidenceLevel: "high",
  };
  it("accepts with confidenceLevel only", () => {
    expect(create.safeParse(baseValid).success).toBe(true);
  });
  it("derives confidenceLevel from FRAME quality when neither legacy confidence field is present", () => {
    const { confidenceLevel: _drop, ...rest } = baseValid;
    const r = create.safeParse(rest);
    expect(r.success).toBe(true);
  });
  it("accepts with confidenceScore only (coerced to numeric string)", () => {
    const { confidenceLevel: _drop, ...rest } = baseValid;
    const r = create.safeParse({ ...rest, confidenceScore: 0.9 });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.confidenceScore).toBe("0.9");
  });
  it("rejects lifecycleStatus 'superseded' without supersededBy", () => {
    const r = create.safeParse({ ...baseValid, lifecycleStatus: "superseded" });
    expect(r.success).toBe(false);
  });
  it("rejects the spec's old lifecycle value 'proposed' (frame_core vocabulary)", () => {
    const r = create.safeParse({ ...baseValid, lifecycleStatus: "proposed" });
    expect(r.success).toBe(false);
  });
  it("accepts the FRAME 2D claim state fields", () => {
    const r = create.safeParse({ ...baseValid, qualityStatus: "CNJ", lifecyclePhase: "ACT", confidenceLevel: "low" });
    expect(r.success).toBe(true);
  });
});

describe("Evidence schema — anchor requirement", () => {
  const { create } = entity("Evidence");
  const base = {
    problemId: "p1",
    claimId: "c1",
    workId: "w1",
    supports: true,
    kind: "data",
    addedByAgentId: "a1",
    addedAt: "2026-06-01T00:00:00Z",
  };
  it("rejects when no anchor (quotationId/locator/extractedText) is present", () => {
    expect(create.safeParse(base).success).toBe(false);
  });
  it("accepts with a locator", () => {
    expect(create.safeParse({ ...base, locator: "p.42", evidenceType: "E:REF" }).success).toBe(true);
  });
});

describe("ClaimRelationship schema — DAG edge shape", () => {
  const { create } = entity("ClaimRelationship");
  it("rejects a self edge", () => {
    expect(
      create.safeParse({ problemId: "p1", fromClaimId: "c1", toClaimId: "c1", type: "implies" }).success,
    ).toBe(false);
  });
  it("accepts a directed claim relationship", () => {
    expect(
      create.safeParse({ problemId: "p1", fromClaimId: "c1", toClaimId: "c2", type: "depends_on" }).success,
    ).toBe(true);
  });
});

describe("FactRelationship schema — no self-relationship", () => {
  const { create } = entity("FactRelationship");
  it("rejects fact related to itself", () => {
    const r = create.safeParse({ factId1: "f1", factId2: "f1", relationshipType: "supports" });
    expect(r.success).toBe(false);
  });
  it("accepts distinct facts", () => {
    const r = create.safeParse({ factId1: "f1", factId2: "f2", relationshipType: "supports" });
    expect(r.success).toBe(true);
  });
});

describe("Work schema — bibliographic constraints", () => {
  const { create } = entity("Work");
  it("rejects an out-of-range year", () => {
    expect(create.safeParse({ kind: "book", title: "T", year: 3000 }).success).toBe(false);
  });
  it("rejects a non-ISO-639 language", () => {
    expect(create.safeParse({ kind: "book", title: "T", language: "english" }).success).toBe(false);
  });
  it("accepts a valid work", () => {
    expect(create.safeParse({ kind: "journal-article", title: "T", year: 2020, language: "en" }).success).toBe(true);
  });
});

describe("update schemas are partial", () => {
  it("Agent update accepts a single-field patch", () => {
    const { update } = entity("Agent");
    expect(update.safeParse({ name: "renamed" }).success).toBe(true);
  });
  it("Claim update does not require the confidence invariant", () => {
    const { update } = entity("Claim");
    expect(update.safeParse({ statement: "tweaked" }).success).toBe(true);
  });
});

describe("Phase 2 reasoning schemas", () => {
  it("accepts ontology axioms with bounded confidence", () => {
    const { create } = entity("OntologyAxiom");
    expect(
      create.safeParse({
        problemId: "p1",
        axiomType: "entity_subsumption",
        subject: "Mercury",
        predicate: "subclass_of",
        object: "Planet",
        confidence: 0.8,
        assertedByAgentId: "agent-1",
      }).success,
    ).toBe(true);
    expect(
      create.safeParse({
        problemId: "p1",
        axiomType: "entity_subsumption",
        subject: "Mercury",
        predicate: "subclass_of",
        object: "Planet",
        confidence: 1.5,
        assertedByAgentId: "agent-1",
      }).success,
    ).toBe(false);
  });

  it("keeps extraction and inference review status closed", () => {
    const candidate = entity("CanonicalTripleCandidate").create.safeParse({
      problemId: "p1",
      sourceTable: "claims",
      statement: "Mercury is a planet.",
      subject: "Mercury",
      predicate: "is_a",
      object: "planet",
      confidence: 0.72,
      extractionMethod: "deterministic_pattern_v1",
      status: "pending",
    });
    expect(candidate.success).toBe(true);

    const inference = entity("ReasoningInference").create.safeParse({
      problemId: "p1",
      inferenceType: "entity_subsumption",
      subject: "Mercury",
      predicate: "subclass_of",
      object: "Body",
      confidence: 0.8,
      reasoner: "local_owl_fragment_v1",
      explanation: "transitive subsumption",
      status: "auto_applied",
    });
    expect(inference.success).toBe(false);
  });
});
