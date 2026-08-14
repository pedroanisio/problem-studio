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
  it("registers all 46 frame_core/FRAME entities with create + update schemas", () => {
    expect(ENTITIES).toHaveLength(46);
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

  it("includes the unified-fixture gap-closure resources", () => {
    expect(ENTITIES.map((e) => e.resource)).toEqual(
      expect.arrayContaining([
        "directions",
        "resumptions",
        "attack-plans",
        "review-patches",
        "tooling-updates",
        "archived-records",
        "breakthrough-classifications",
      ]),
    );
  });
});

describe("BreakthroughClassification schema (BCP-VOCAB §6.3)", () => {
  const { create } = entity("BreakthroughClassification");
  const valid = {
    problemId: "problem:p1",
    trialId: "trial:t1",
    classificationLabel: "CL:PRI",
    primary: { operator: "SBO-4", status: "DRV", layer: "S:R", diagnostics: [] },
    generative: [{ operator: "GBO-1", status: "CNJ" }],
    mbcCheck: { "MBC-1": true, "MBC-2": true, "MBC-3": true, "MBC-4": true },
    qualifies: true,
    ref: "Rousseau & Sheehan (1978)",
  };

  it("accepts a well-formed qualifying classification", () => {
    expect(create.safeParse(valid).success).toBe(true);
  });

  it("rejects a GBO as the primary operator (AX-B5/AP-B3)", () => {
    const r = create.safeParse({ ...valid, primary: { operator: "GBO-1", status: "DRV" } });
    expect(r.success).toBe(false);
  });

  it("rejects a qualifying breakthrough that also carries an nqCode (AP-B4)", () => {
    const r = create.safeParse({ ...valid, nqCode: "NQ:REF" });
    expect(r.success).toBe(false);
  });

  it("accepts a successful-but-incremental attack tagged with an nqCode", () => {
    const r = create.safeParse({
      ...valid,
      primary: { operator: "SBO-4", status: "DRV", layer: "S:R" },
      mbcCheck: { "MBC-1": true, "MBC-2": false, "MBC-3": false, "MBC-4": false },
      qualifies: false,
      nqCode: "NQ:REF",
    });
    expect(r.success).toBe(true);
  });

  it("rejects an unknown classification label (closed enum)", () => {
    const r = create.safeParse({ ...valid, classificationLabel: "CL:BOGUS" });
    expect(r.success).toBe(false);
  });

  it("rejects unknown keys (strict)", () => {
    const r = create.safeParse({ ...valid, bogus: 1 });
    expect(r.success).toBe(false);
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
  // G3: an agent can be registered from identity alone — no activity window.
  it("accepts an AI agent from identity alone (model, no first/lastSeen)", () => {
    const r = create.safeParse({ type: "ai_model", name: "Claude Opus 4.8", model: "claude-opus-4-8" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.model).toBe("claude-opus-4-8");
  });
});

describe("Work schema — kind taxonomy (G4)", () => {
  const { create } = entity("Work");
  // G4: computational-research artifact kinds; plus the canonical frame-schema.ts
  // kinds (synthesis/web) and source-note that the closed enum had omitted.
  it.each(["code-repository", "database", "unpublished", "synthesis", "web", "source-note"])(
    "accepts the work kind %s",
    (kind) => {
      expect(create.safeParse({ kind, title: "T" }).success).toBe(true);
    },
  );
  it("still rejects an unknown work kind (closed enum)", () => {
    expect(create.safeParse({ kind: "blog-post", title: "T" }).success).toBe(false);
  });
});

describe("Problem schema — FRAME verdict tuple fields", () => {
  const { create } = entity("Problem");
  it("accepts optional FRAME problem tuple and current verdict fields", () => {
    const r = create.safeParse({
      title: "H(668)",
      domain: "combinatorics",
      target: "Hadamard matrix H(668)",
      statement: "exists H in {-1,1}^{668x668}: H H^T = 668 I",
      context: { sigma: "Hadamard" },
      assumptions: { A: [] },
      rules: { Ru: [] },
      constants: { C: [668] },
      interpretations: { I: [] },
      model: { M: "matrix" },
      maxDepth: 4,
      problemVerdict: "V:RUV",
      verdictConfidence: 0.5,
      verdictBasis: "clauses:1/2 critical satisfied",
    });
    expect(r.success).toBe(true);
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
    falsifier: "a concrete counterexample would refute this",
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

describe("Evidence schema — substantiation requirement (G1) + kind taxonomy (G2)", () => {
  const { create } = entity("Evidence");
  const base = {
    problemId: "p1",
    claimId: "c1",
    supports: true,
    kind: "data",
    addedByAgentId: "a1",
    addedAt: "2026-06-01T00:00:00Z",
  };
  it("rejects when NONE of quotationId/locator/extractedText/note is present", () => {
    expect(create.safeParse({ ...base, workId: "w1" }).success).toBe(false);
  });
  it("accepts a citation anchored by a locator", () => {
    expect(create.safeParse({ ...base, workId: "w1", kind: "citation", locator: "p.42", evidenceType: "E:REF" }).success).toBe(true);
  });
  // G1: generated evidence has no source work and no textual anchor — a note
  // describing it must substantiate it.
  it("accepts generated evidence with only a note and no workId", () => {
    const r = create.safeParse({ ...base, kind: "computation", evidenceType: "E:CMP", note: "ran book_ramsey toolkit; no B_{n-1} for n=4 witness" });
    expect(r.success).toBe(true);
  });
  it("rejects generated evidence that is empty (no note, no anchor, no work)", () => {
    expect(create.safeParse({ ...base, kind: "computation" }).success).toBe(false);
  });
  // G2: kinds that exist in evidenceType (E:CMP/E:ENM/E:WIT) are now valid kinds.
  it.each(["computation", "enumeration", "witness"])("accepts the generated-evidence kind %s", (kind) => {
    expect(create.safeParse({ ...base, kind, note: `${kind} evidence` }).success).toBe(true);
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

describe("Clause schema — verdict inputs", () => {
  const { create } = entity("Clause");
  it("accepts a first-class verdict-critical clause", () => {
    const r = create.safeParse({
      problemId: "p1",
      type: "CL:UNV",
      statement: "All required rows satisfy the invariant.",
      status: "CS:UCK",
      verdictCritical: true,
      evidence: "E:REF",
      nodeVerdict: "UNDETERMINED",
    });
    expect(r.success).toBe(true);
  });

  it("rejects unknown clause status and node verdict labels", () => {
    expect(create.safeParse({ problemId: "p1", type: "CL:UNV", statement: "x", status: "SAT" }).success).toBe(false);
    expect(
      create.safeParse({ problemId: "p1", type: "CL:UNV", statement: "x", nodeVerdict: "MAYBE" }).success,
    ).toBe(false);
  });
});

describe("ClauseStatusUpdate schema — audit event shape", () => {
  const { create } = entity("ClauseStatusUpdate");
  it("accepts a status transition event with tool provenance", () => {
    expect(
      create.safeParse({
        clauseId: "cl1",
        status: "CS:SAT",
        evidence: "E:CMP",
        toolRef: "gate-1",
        at: "2026-06-01T00:00:00Z",
      }).success,
    ).toBe(true);
  });
});

describe("DM-4 structural knowledge schemas", () => {
  it("accepts reusable constructions", () => {
    const { create } = entity("Construction");
    expect(
      create.safeParse({
        problemId: "p1",
        name: "Williamson lift",
        inputSpec: "orders divisible by 4",
        outputSpec: "Hadamard candidates",
        method: "compose circulant blocks",
        coverage: "n=4k",
        operator: "SBO-1",
        failureAt: [{ instance: "n=668", reason: "parameter obstruction" }],
        referenceIds: ["w1"],
      }).success,
    ).toBe(true);
  });

  it("accepts obstructions carrying claim quality and evidence type", () => {
    const { create } = entity("Obstruction");
    expect(
      create.safeParse({
        problemId: "p1",
        kind: "Combinatorial",
        description: "No compatible block family exists.",
        formalStatement: "not exists B satisfying constraints",
        severity: "Blocking",
        blocks: ["CONS-1"],
        qualityStatus: "VRF",
        evidenceType: "E:PRF",
        verifiedBy: "proof-check-1",
      }).success,
    ).toBe(true);
  });

  it("accepts reductions and opaque formal models", () => {
    expect(
      entity("Reduction").create.safeParse({
        problemId: "p1",
        from: "H(668)",
        to: "auxiliary design",
        direction: "Sufficient",
        referenceWorkId: "w1",
      }).success,
    ).toBe(true);
    expect(
      entity("FormalModel").create.safeParse({
        problemId: "p1",
        modelType: "spectral-sheaf",
        payload: { nodes: [], edges: [] },
        status: "Framework",
        verification: "schema-only",
      }).success,
    ).toBe(true);
  });
});

describe("DM-5 method-side attack history schemas", () => {
  it("accepts FRAME session containers and proposed trials", () => {
    expect(
      entity("FrameSession").create.safeParse({
        problemId: "p1",
        agentId: "agent-1",
        formalizationLevel: "FL-2",
        toolsAvailable: ["TL:CAS", "TL:SAT"],
        resourceLimits: [{ dimension: "time", threshold: "2h" }],
        startedAt: "2026-06-01T00:00:00Z",
        verdict: "V:RUV",
        confidence: 0.5,
        terminationReason: "TM-2",
      }).success,
    ).toBe(true);

    expect(
      entity("ProposedTrial").create.safeParse({
        problemId: "p1",
        directionId: "DIR-1",
        label: "Search Williamson parameters",
        strategyType: "ST:SEA",
        basis: "SB:HEU",
        novelty: "NV:NEW",
        operator: "SBO-1",
        compositionPattern: "CP-1",
        plannedSteps: ["enumerate parameter candidates"],
        toolNeeds: ["TL:CAS"],
        expectedLeverage: "prunes search",
        risk: "parameter space may be too large",
        frontier: "FR:UNT",
      }).success,
    ).toBe(true);
  });

  it("rejects failed trials without failure mode and insight audit", () => {
    const trial = {
      problemId: "p1",
      agentId: "agent-1",
      timestamp: "2026-06-01T00:00:00Z",
      strategy: {
        type: "ST:SEA",
        description: "bounded enumeration",
        basis: "SB:HEU",
        novelty: "NV:NEW",
      },
      execution: {
        stepsCompleted: 1,
        stepsTotal: 2,
        haltedReason: "HR:ERR",
        steps: [{ index: 0, action: "run enumerator", status: "ASR", evidence: "E:HEU" }],
      },
      outcome: "TO:FAL",
    };
    expect(entity("Trial").create.safeParse(trial).success).toBe(false);
    expect(
      entity("Trial").create.safeParse({
        ...trial,
        failureMode: { code: "FM:EXE", fault: "Execution", detail: "tool timeout" },
        insights: [
          {
            id: "I-timeout",
            type: "IN:TOL",
            scope: "IS:LOC",
            confidence: "E:HEU",
            statement: "enumeration needs tighter pruning",
            actionable: true,
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("accepts a superseded proposed trial and enforces its supersession marker", () => {
    const base = {
      problemId: "p1",
      directionId: "DIR-1",
      label: "Cayley on Z_2 x Z_{2n-1}",
      strategyType: "ST:SEA",
      basis: "SB:LIT",
      novelty: "NV:VAR",
      operator: "SBO-4",
      plannedSteps: ["enumerate parameters"],
      expectedLeverage: "prunes search",
      risk: "search space large",
      frontier: "FR:UNT",
    };
    // superseded: marker + replacement pointer + reason
    expect(
      entity("ProposedTrial").create.safeParse({
        ...base,
        supersededAt: "2026-06-04T00:00:00Z",
        supersededBy: "proposal:PT-010-n100-2block-ip",
        supersedeReason: "generalized by the 2-block circulant",
      }).success,
    ).toBe(true);
    // supersededBy/supersedeReason without the supersededAt marker is rejected
    expect(entity("ProposedTrial").create.safeParse({ ...base, supersededBy: "x" }).success).toBe(false);
    expect(entity("ProposedTrial").create.safeParse({ ...base, supersedeReason: "x" }).success).toBe(false);
  });

  it("accepts build-2 proposed-trial planning metadata and decomposition operators", () => {
    const proposedTrial = {
      problemId: "p1",
      directionId: "DIR-IND",
      label: "Inductive lift after residue split",
      strategyType: "ST:DEC",
      basis: "SB:DRV",
      novelty: "NV:NEW",
      operator: "LDR-6",
      plannedSteps: ["split the live route", "verify the inductive acceptance test"],
      expectedLeverage: "turns the large route into reusable subproblems",
      risk: "complexity remains high",
      frontier: "FR:VIA",
      rank: 1,
      successCriterion: "subproblem certificates verify independently",
      predictedFailureMode: { code: "FM:CPX", detail: "state space remains too large" },
    };

    expect(entity("ProposedTrial").create.safeParse(proposedTrial).success).toBe(true);
    expect(entity("ProposedTrial").create.safeParse({ ...proposedTrial, operator: "BAD-1" }).success).toBe(false);
    expect(entity("ProposedTrial").create.safeParse({ ...proposedTrial, rank: 1.5 }).success).toBe(false);
  });

  it("accepts build-2 status corrections as structured frontier patches", () => {
    expect(
      entity("StatusCorrection").create.safeParse({
        problemId: "p1",
        statement: "Split D6a into cheap and large subroutes",
        reason: "The stale label collapsed two distinct frontier states.",
        oldStatus: { D6a: "FR:PRM" },
        newStatus: { "D6a-cheap": "FR:DED", "D6a-large": "FR:UNT" },
        oldLabel: "D6a",
        newLabel: "D6a-cheap/D6a-large",
      }).success,
    ).toBe(true);

    expect(entity("StatusCorrection").create.safeParse({ problemId: "p1", statement: "" }).success).toBe(false);
  });

  it("accepts gate records and persisted structural scans", () => {
    expect(
      entity("GateRecord").create.safeParse({
        problemId: "p1",
        gate: "GT-1",
        tool: "TL:CAS",
        query: "check determinant constraints",
        result: "passed",
        producesEvidence: "E:COD",
      }).success,
    ).toBe(true);
    expect(
      entity("StructuralScan").create.safeParse({
        problemId: "p1",
        sTuple: [{ layer: "S:O", status: "ASR" }],
        operatorAssessments: [{ operator: "SBO-1", affirmativeCount: 2, rank: "HIGH" }],
        rankedCandidates: [{ order: 1, directionId: "DIR-1", primaryOperator: "SBO-1" }],
      }).success,
    ).toBe(true);
  });
});

describe("Fact schema — FRAME four-value kind", () => {
  const { create } = entity("Fact");
  it("accepts the four-value fact kind and optional epistemic category", () => {
    const r = create.safeParse({
      problemId: "p1",
      statement: "2+2=4",
      domainContext: "arithmetic",
      kind: "given",
      epistemicCategory: "empirical",
      provisional: true,
    });
    expect(r.success).toBe(true);
  });

  it("rejects former claim taxonomy labels as fact kind", () => {
    expect(
      create.safeParse({
        problemId: "p1",
        statement: "observed result",
        domainContext: "experiment",
        kind: "empirical",
      }).success,
    ).toBe(false);
  });

  it("requires source fact ids for derived facts", () => {
    expect(
      create.safeParse({
        problemId: "p1",
        statement: "derived result",
        domainContext: "proof",
        kind: "derived",
      }).success,
    ).toBe(false);
    expect(
      create.safeParse({
        problemId: "p1",
        statement: "derived result",
        domainContext: "proof",
        kind: "derived",
        derivedFromFactIds: ["f1"],
      }).success,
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
    expect(
      create.safeParse({
        kind: "journal-article",
        title: "T",
        year: 2020,
        language: "en",
        peerReview: "peer-reviewed",
      }).success,
    ).toBe(true);
  });
  it("rejects unknown peer-review status", () => {
    expect(create.safeParse({ kind: "preprint", title: "T", peerReview: "blog" }).success).toBe(false);
  });
});

describe("WatchCondition and Observation schemas — monitor boundary", () => {
  it("accepts a watch condition with explicit affected target", () => {
    expect(
      entity("WatchCondition").create.safeParse({
        problemId: "p1",
        watching: "arXiv updates for H(668)",
        triggerKind: "peer-review",
        effect: "advances-frontier",
        affects: { directionId: "DIR-1" },
        resultingStatus: "FR:PRM",
        watchSources: ["arXiv"],
      }).success,
    ).toBe(true);
  });

  it("rejects weak monitor observations and accepts reference-grade observations", () => {
    const weak = {
      problemId: "p1",
      watchId: "w1",
      statement: "rumor says solved",
      evidenceType: "E:HEU",
      observedAt: "2026-06-01T00:00:00Z",
    };
    expect(entity("Observation").create.safeParse(weak).success).toBe(false);
    expect(entity("Observation").create.safeParse({ ...weak, evidenceType: "E:REF" }).success).toBe(true);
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

describe("Unified-fixture gap-closure schemas", () => {
  it("accepts directions and enforces the FRAME frontier status enum", () => {
    const { create } = entity("Direction");
    expect(
      create.safeParse({
        problemId: "p1",
        directionId: "D-reduction",
        status: "FR:PRM",
        label: "Codegree reduction",
        basis: ["trial:t-reduce"],
        proposed: false,
      }).success,
    ).toBe(true);
    expect(
      create.safeParse({
        problemId: "p1",
        directionId: "D-bad",
        status: "IN_PROGRESS",
        label: "not a frontier status",
      }).success,
    ).toBe(false);
  });

  it("accepts resumptions with optional additions", () => {
    expect(
      entity("Resumption").create.safeParse({
        problemId: "p1",
        dead: ["old route"],
        promising: ["new route"],
        untried: [],
        nextAction: "verify the route",
        doNotRepeat: ["old route"],
        promisingAdditions: ["external family"],
        doNotRepeatAdditions: ["stale parameter"],
      }).success,
    ).toBe(true);
  });

  it("keeps attack/review/tooling status fields open because FRAME defines no closed set", () => {
    expect(
      entity("AttackPlan").create.safeParse({
        problemId: "p1",
        status: "IN_PROGRESS",
        goal: "Find a construction",
        basis: { knownRoute: "Paley" },
        plannedGates: [{ id: "gate:one", tool: "TL:CAS" }],
        doNotRepeat: ["naive annealing"],
        executed: ["A1"],
      }).success,
    ).toBe(true);
    expect(
      entity("AttackPlan").create.safeParse({
        problemId: "p1",
        status: "NEEDS_REVIEW",
        goal: "Open-set status is allowed",
      }).success,
    ).toBe(true);
    expect(
      entity("ReviewPatch").create.safeParse({
        problemId: "p1",
        status: "APPLIED",
        keepProblemVerdict: "V:OPN",
        note: "verdict unchanged",
        appliedAt: "2026-06-05T00:00:00Z",
      }).success,
    ).toBe(true);
    expect(
      entity("ToolingUpdate").create.safeParse({
        problemId: "p1",
        status: "APPLIED",
        keepProblemVerdict: "V:OPN",
        appliedAt: "2026-06-05T00:00:00Z",
        addedByAgentId: "agent-1",
        artifact: "work:toolkit",
        note: "tooling added",
        producedEvidence: ["E:COD", "E:CMP"],
      }).success,
    ).toBe(true);
    expect(
      entity("ToolingUpdate").create.safeParse({
        problemId: "p1",
        status: "APPLIED",
        producedEvidence: ["E:MADE-UP"],
      }).success,
    ).toBe(false);
  });

  it("accepts archived records as heterogeneous tombstones and stays strict", () => {
    const archivedRecord = {
      problemId: "p1",
      fromCollection: "facts",
      originalId: "fact:conference-regime",
      reason: "obsolete parameter",
      supersededAt: "2026-06-05T00:00:00Z",
      record: { id: "fact:conference-regime", problemId: "p1", statement: "old fact" },
    };
    expect(entity("ArchivedRecord").create.safeParse(archivedRecord).success).toBe(true);
    expect(entity("ArchivedRecord").create.safeParse({ ...archivedRecord, surprise: true }).success).toBe(false);
  });
});
