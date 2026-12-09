import { describe, expect, it } from "vitest";

import {
  ANY_OPERATORS,
  ASSIGNMENT_STATUSES,
  assertClaimDagAcyclic,
  assertClaimEvidenceConsistency,
  assertStableAtSessionBoundary,
  breakthroughClassificationErrors,
  canonicalClaimStateFromLifecycle,
  CLASSIFICATION_LABELS,
  claimStateErrors,
  defaultVerdictCritical,
  deriveDirectionFrontier,
  deriveFrontier,
  deriveProblemVerdictFromClauses,
  EVIDENCE_TYPES,
  frameConfidenceFromClauses,
  frameConfidenceLevel,
  frameLifecycleLabel,
  FRONTIER_STATUSES,
  GENERATIVE_OPERATORS,
  isJudgmentVerdict,
  MBC_CONDITIONS,
  monitorWatches,
  NQ_CODES,
  normalizeClaimState,
  problemVerdictErrors,
  STRUCTURAL_OPERATORS,
  trialHistoryErrors,
  trialToFrontierStatus,
} from "../../src/domain/frame-core.js";

// A well-formed, qualifying classification used as the baseline; individual
// tests mutate one field to exercise each gating rule.
function validClassification() {
  return {
    classificationLabel: "CL:PRI",
    primary: { operator: "SBO-4", status: "DRV", layer: "S:R", affirmativeCount: 1, diagnostics: [] },
    secondary: [],
    generative: [{ operator: "GBO-1", status: "CNJ" }],
    mbcCheck: { "MBC-1": true, "MBC-2": true, "MBC-3": true, "MBC-4": true },
    qualifies: true,
    nqCode: undefined as string | undefined,
    disputed: false,
    disputedAlternatives: [] as string[],
  };
}

describe("FRAME build-2 vocabulary constants", () => {
  it("accepts code artifacts as evidence without making them proof-grade by themselves", () => {
    expect(EVIDENCE_TYPES).toContain("E:COD");
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:COD" }])).toEqual([
      "VRF requires evidence of strength ≥ medium ({E:PRF,E:CMP,E:ENM,E:REF,E:DRV,E:WIT})",
    ]);
  });

  it("models proposed-trial operators as breakthrough or decomposition moves", () => {
    expect(ANY_OPERATORS).toContain("SBO-1");
    expect(ANY_OPERATORS).toContain("GBO-2");
    expect(ANY_OPERATORS).toContain("LDR-6");
    expect(ANY_OPERATORS).toContain("GEN-2");
  });
});

describe("FRAME claim-state derivations", () => {
  it("derives public lifecycle labels from the 2D state", () => {
    expect(frameLifecycleLabel({ qualityStatus: "VRF", lifecyclePhase: "ACT" })).toBe("proven");
    expect(frameLifecycleLabel({ qualityStatus: "RFT", lifecyclePhase: "SUP" })).toBe("refuted");
    expect(frameLifecycleLabel({ qualityStatus: "ASR", lifecyclePhase: "SUP" })).toBe("superseded");
    expect(frameLifecycleLabel({ qualityStatus: "CNJ", lifecyclePhase: "ACT" })).toBe("assumed");
    expect(frameLifecycleLabel({ qualityStatus: "ASR", lifecyclePhase: "ACT" })).toBe("asserted");
  });

  it("derives confidence bands from quality only", () => {
    expect(frameConfidenceLevel("VRF")).toBe("verified");
    // ADR-0035: no ungated status outranks DRV.
    expect(frameConfidenceLevel("RCL")).toBe("low");
    expect(frameConfidenceLevel("ASR")).toBe("low");
    expect(frameConfidenceLevel("DRV")).toBe("moderate");
    expect(frameConfidenceLevel("CNJ")).toBe("low");
    expect(frameConfidenceLevel("UNK")).toBe("speculative");
    expect(frameConfidenceLevel("OPN")).toBe("speculative");
    expect(frameConfidenceLevel("RFT")).toBe("speculative");
  });

  it("maps legacy lifecycle labels into canonical 2D states for migration compatibility", () => {
    expect(canonicalClaimStateFromLifecycle("proven")).toEqual({ qualityStatus: "VRF", lifecyclePhase: "ACT" });
    expect(canonicalClaimStateFromLifecycle("refuted")).toEqual({ qualityStatus: "RFT", lifecyclePhase: "SUP" });
    expect(canonicalClaimStateFromLifecycle("superseded")).toEqual({ qualityStatus: "ASR", lifecyclePhase: "SUP" });
    expect(canonicalClaimStateFromLifecycle("assumed")).toEqual({ qualityStatus: "CNJ", lifecyclePhase: "ACT" });
    expect(canonicalClaimStateFromLifecycle("asserted")).toEqual({ qualityStatus: "ASR", lifecyclePhase: "ACT" });
  });

  it("normalizes partial state input and rejects illegal reachability pairs", () => {
    expect(normalizeClaimState({ lifecycleStatus: "assumed" })).toEqual({ qualityStatus: "CNJ", lifecyclePhase: "ACT" });
    expect(claimStateErrors({ qualityStatus: "UNK", lifecyclePhase: "SUP" })).toHaveLength(1);
    expect(claimStateErrors({ qualityStatus: "OPN", lifecyclePhase: "CTD" })).toHaveLength(1);
    expect(claimStateErrors({ qualityStatus: "RFT", lifecyclePhase: "ACT" })).toHaveLength(1);
    expect(claimStateErrors({ qualityStatus: "VRF", lifecyclePhase: "ACT" })).toEqual([]);
  });

  it("flags transient verified-contested states at session boundary", () => {
    expect(
      assertStableAtSessionBoundary([
        { id: "c1", qualityStatus: "VRF", lifecyclePhase: "CTD" },
        { id: "c2", qualityStatus: "ASR", lifecyclePhase: "CTD" },
      ]),
    ).toEqual([expect.stringContaining("c1")]);
  });
});

describe("FRAME structural frontier derivation", () => {
  it("derives frontier from constructions, obstructions, and trial outcomes without authored rows", () => {
    expect(
      deriveFrontier({
        constructions: [
          { id: "CONS-A", name: "A" },
          { id: "CONS-B", name: "B" },
          { id: "CONS-C", name: "C" },
        ],
        obstructions: [
          { id: "OBST-1", severity: "Partial", blocks: ["CONS-A"] },
          { id: "OBST-2", severity: "Blocking", blocks: ["CONS-B"] },
        ],
        trials: [
          { id: "TR-1", outcome: "TO:PAR", discharges: "CONS-A" },
          { id: "TR-2", outcome: "TO:PAR", discharges: "CONS-B" },
          { id: "TR-3", outcome: "TO:EXC", discharges: "CONS-C" },
        ],
      }),
    ).toEqual([
      { strategy: "CONS-A", status: "FR:PRM", basis: ["OBST-1", "TR-1"], priority: null, note: "A" },
      { strategy: "CONS-B", status: "FR:DED", basis: ["OBST-2", "TR-2"], priority: null, note: "B" },
      { strategy: "CONS-C", status: "FR:DED", basis: ["TR-3"], priority: null, note: "C" },
    ]);
  });

  it("maps executed trial outcomes and failure modes into frontier status", () => {
    expect(trialToFrontierStatus("TO:PAR")).toBe("FR:PRM");
    expect(trialToFrontierStatus("TO:EXC")).toBe("FR:DED");
    expect(trialToFrontierStatus("TO:FAL", "FM:KNG")).toBe("FR:BLK");
    expect(trialToFrontierStatus("TO:FAL", "FM:EXE")).toBe("FR:RTY");
    expect(trialToFrontierStatus("TO:FAL", "FM:CPX")).toBe("FR:VIA");
  });
});

// ADR-0030. Three defects in one derivation, all with the same signature: an
// outcome the mapping has no case for silently became "never attempted", so the
// ledger reported a history that never happened (FRAME-VISION "a dropped write
// is a ledger reporting a history which never happened").
describe("FRAME frontier: every trial outcome has a case (ADR-0030)", () => {
  it("carries a terminal SOLVED status, extending the frozen TRAIL value set", () => {
    // TRAIL v0.1.0 §10.2 has six statuses and no member for a discharged
    // direction, because a TO:SOL trial ends its analysis (EPCL V:SOL) and the
    // frontier stops being the interesting object. FRAME keeps the frontier
    // readable after a solve, so it declares the seventh as an EXTENSION —
    // surfaced by the trail-align generator, never backported into trail.ttl.
    expect(FRONTIER_STATUSES).toContain("FR:SOL");
    expect(FRONTIER_STATUSES).toHaveLength(7);
  });

  it("maps a solved trial to FR:SOL rather than falling through to untried", () => {
    expect(trialToFrontierStatus("TO:SOL")).toBe("FR:SOL");
  });

  it("keeps a deferred trial viable, as TRAIL RULE TO-5 requires", () => {
    // "TO:DEF preserves the strategy as VIABLE on the frontier (§10)" — a
    // spec-mandated mapping that the fallthrough silently violated.
    expect(trialToFrontierStatus("TO:DEF")).toBe("FR:VIA");
  });

  it("reports no movement — not FR:UNT — for outcomes that do not move the frontier", () => {
    // A superseded trial is governed by the trial that superseded it, so it
    // moves nothing. That is a DIFFERENT fact from "untried", and conflating
    // them is what made TO:SOL read as never-attempted. null says it plainly.
    expect(trialToFrontierStatus("TO:SUP")).toBeNull();
    expect(trialToFrontierStatus("TO:NOPE" as string)).toBeNull();
  });

  it("treats a solve as decisive regardless of any recorded failure mode", () => {
    // Failure-mode dispatch runs before outcome dispatch for TO:FAL's sake; a
    // solved trial must not be re-read as blocked because a mode was recorded.
    expect(trialToFrontierStatus("TO:SOL", "FM:CPX")).toBe("FR:SOL");
    expect(trialToFrontierStatus("TO:SOL", "FM:SUN")).toBe("FR:SOL");
  });
});

describe("FRAME frontier: FR:SOL precedence in the derivation (ADR-0030)", () => {
  it("marks a construction solved when a trial discharges it", () => {
    expect(
      deriveFrontier({
        constructions: [{ id: "CONS-A", name: "A" }],
        obstructions: [],
        trials: [{ id: "TR-1", outcome: "TO:SOL", discharges: "CONS-A" }],
      }),
    ).toEqual([{ strategy: "CONS-A", status: "FR:SOL", basis: ["TR-1"], priority: null, note: "A" }]);
  });

  it("lets a verified solution override a blocking obstruction", () => {
    // A construction that demonstrably produced a solution is not blocked by a
    // barrier that says it cannot: the solution is the counterexample. Both ids
    // stay in `basis`, so the disagreement is inspectable rather than erased.
    expect(
      deriveFrontier({
        constructions: [{ id: "CONS-A", name: "A" }],
        obstructions: [{ id: "OBST-1", severity: "Blocking", blocks: ["CONS-A"] }],
        trials: [{ id: "TR-1", outcome: "TO:SOL", discharges: "CONS-A" }],
      }),
    ).toEqual([{ strategy: "CONS-A", status: "FR:SOL", basis: ["OBST-1", "TR-1"], priority: null, note: "A" }]);
  });

  it("keeps FR:SOL terminal against a later exclusion, and records both trials", () => {
    // TO:SOL requires EPCL V:SOL on every targeted clause (TRAIL RULE TO-1);
    // TO:EXC only claims inapplicability. A constructed, verified solution wins
    // — and the contradiction stays visible in the basis for a reviewer.
    const [entry] = deriveFrontier({
      constructions: [{ id: "CONS-A", name: "A" }],
      obstructions: [],
      trials: [
        { id: "TR-1", outcome: "TO:SOL", discharges: "CONS-A" },
        { id: "TR-2", outcome: "TO:EXC", discharges: "CONS-A" },
      ],
    });
    expect(entry.status).toBe("FR:SOL");
    expect(entry.basis).toEqual(["TR-1", "TR-2"]);
  });

  it("is order-independent: an exclusion recorded before the solve still yields FR:SOL", () => {
    const [entry] = deriveFrontier({
      constructions: [{ id: "CONS-A", name: "A" }],
      obstructions: [],
      trials: [
        { id: "TR-2", outcome: "TO:EXC", discharges: "CONS-A" },
        { id: "TR-1", outcome: "TO:SOL", discharges: "CONS-A" },
      ],
    });
    expect(entry.status).toBe("FR:SOL");
  });

  it("records a no-movement trial in the basis without changing the status", () => {
    // The path is preserved even when it moves nothing (FRAME-VISION
    // "preserve not merely the conclusion, but the path that produced it").
    expect(
      deriveFrontier({
        constructions: [{ id: "CONS-A", name: "A" }],
        obstructions: [],
        trials: [{ id: "TR-1", outcome: "TO:SUP", discharges: "CONS-A" }],
      }),
    ).toEqual([{ strategy: "CONS-A", status: "FR:UNT", basis: ["TR-1"], priority: null, note: "A" }]);
  });
});

// ADR-0030 part 2. `trials.discharges` is a STRICT FK to directions(directionId)
// (ADR RI-4), but the derivation matched it against CONSTRUCTION ids and dropped
// anything that missed. Sessions only worked when an author happened to give a
// direction the same id as its construction — an undocumented coincidence, not a
// discipline. Where the ids differed, EVERY outcome vanished, dead ones included.
describe("FRAME frontier: trials reach constructions through their direction (ADR-0030)", () => {
  it("resolves a trial through the direction it discharges to that direction's construction", () => {
    expect(
      deriveFrontier({
        constructions: [{ id: "CONS-A", name: "A" }],
        obstructions: [],
        directions: [{ directionId: "D-reduction", constructionId: "CONS-A" }],
        trials: [{ id: "TR-1", outcome: "TO:SOL", discharges: "D-reduction" }],
      }),
    ).toEqual([{ strategy: "CONS-A", status: "FR:SOL", basis: ["TR-1"], priority: null, note: "A" }]);
  });

  it("no longer silently drops an exclusion whose direction id differs from the construction id", () => {
    // The regression that mattered most: a dead route reading as untried.
    const [entry] = deriveFrontier({
      constructions: [{ id: "CONS-A", name: "A" }],
      obstructions: [],
      directions: [{ directionId: "D-1", constructionId: "CONS-A" }],
      trials: [{ id: "TR-1", outcome: "TO:EXC", discharges: "D-1" }],
    });
    expect(entry.status).toBe("FR:DED");
    expect(entry.basis).toEqual(["TR-1"]);
  });

  it("still honours the legacy convention of a direction id equal to a construction id", () => {
    // Existing instances (the H(668) fixture included) author them equal. The
    // resolution is additive: direction link first, direct id match as fallback.
    expect(
      deriveFrontier({
        constructions: [{ id: "CONS-A", name: "A" }],
        obstructions: [],
        directions: [{ directionId: "CONS-A", constructionId: null }],
        trials: [{ id: "TR-1", outcome: "TO:PAR", discharges: "CONS-A" }],
      })[0].status,
    ).toBe("FR:PRM");
  });

  it("ignores a trial whose direction resolves to no known construction", () => {
    // Nothing to move, so nothing moves — but the entry must not be invented.
    expect(
      deriveFrontier({
        constructions: [{ id: "CONS-A", name: "A" }],
        obstructions: [],
        directions: [{ directionId: "D-9", constructionId: "CONS-GONE" }],
        trials: [{ id: "TR-1", outcome: "TO:SOL", discharges: "D-9" }],
      }),
    ).toEqual([{ strategy: "CONS-A", status: "FR:UNT", basis: [], priority: null, note: "A" }]);
  });
});

// ADR-0030 part 3. `directions.status` is an authored column moved only by the
// watch-delta path, shadowing a frontier that FRAME-VISION says must be derived
// ("No Ungated Layers": a lightweight layer's entries are VIEWS, derived and
// disposable, never claims themselves). The derivation is the authority; the
// stored column is reported beside it, and any disagreement is named.
describe("FRAME direction frontier is derived, and drift against the stored column is reported", () => {
  it("moves a planned direction by the outcome of the trial that discharged it", () => {
    expect(
      deriveDirectionFrontier({
        directions: [{ directionId: "D-1", status: "FR:UNT", label: "SAT encoding" }],
        trials: [{ id: "TR-1", outcome: "TO:SOL", discharges: "D-1" }],
      }),
    ).toEqual([
      { directionId: "D-1", status: "FR:SOL", storedStatus: "FR:UNT", drift: true, basis: ["TR-1"], label: "SAT encoding" },
    ]);
  });

  it("reports no drift when the stored column already agrees with the derivation", () => {
    const [entry] = deriveDirectionFrontier({
      directions: [{ directionId: "D-1", status: "FR:DED", label: "greedy" }],
      trials: [{ id: "TR-1", outcome: "TO:EXC", discharges: "D-1" }],
    });
    expect(entry).toMatchObject({ status: "FR:DED", storedStatus: "FR:DED", drift: false });
  });

  it("keeps the most decisive outcome when several trials discharge one direction", () => {
    // Order-independent: the ranking decides, not arrival order.
    const ranked = (outcomes: Array<{ id: string; outcome: string }>) =>
      deriveDirectionFrontier({
        directions: [{ directionId: "D-1", status: "FR:UNT", label: "" }],
        trials: outcomes.map((o) => ({ ...o, discharges: "D-1" })),
      })[0].status;
    expect(ranked([{ id: "T1", outcome: "TO:PAR" }, { id: "T2", outcome: "TO:EXC" }])).toBe("FR:DED");
    expect(ranked([{ id: "T2", outcome: "TO:EXC" }, { id: "T1", outcome: "TO:PAR" }])).toBe("FR:DED");
    expect(ranked([{ id: "T2", outcome: "TO:EXC" }, { id: "T3", outcome: "TO:SOL" }])).toBe("FR:SOL");
  });

  it("falls back to the authored status for a direction no trial has discharged", () => {
    // A plan-time guess is all there is until a trial runs; it is reported as
    // the derived value with no drift, not overwritten with FR:UNT.
    expect(
      deriveDirectionFrontier({
        directions: [{ directionId: "D-2", status: "FR:PRM", label: "planned" }],
        trials: [],
      }),
    ).toEqual([
      { directionId: "D-2", status: "FR:PRM", storedStatus: "FR:PRM", drift: false, basis: [], label: "planned" },
    ]);
  });

  it("records a no-movement trial without letting it disturb the derived status", () => {
    const [entry] = deriveDirectionFrontier({
      directions: [{ directionId: "D-1", status: "FR:PRM", label: "" }],
      trials: [{ id: "TR-1", outcome: "TO:SUP", discharges: "D-1" }],
    });
    expect(entry).toMatchObject({ status: "FR:PRM", basis: ["TR-1"], drift: false });
  });

  it("ignores a trial that discharges an unknown direction", () => {
    expect(
      deriveDirectionFrontier({
        directions: [{ directionId: "D-1", status: "FR:UNT", label: "" }],
        trials: [{ id: "TR-1", outcome: "TO:SOL", discharges: "D-GONE" }],
      })[0],
    ).toMatchObject({ status: "FR:UNT", basis: [] });
  });
});

describe("FRAME DM-5 trial history invariants", () => {
  it("requires failed trials to carry a failure mode and at least one insight", () => {
    expect(trialHistoryErrors({ outcome: "TO:FAL", insights: [] })).toEqual([
      "TO:FAL requires at least one insight",
      "TO:FAL requires a failureMode",
    ]);
    expect(
      trialHistoryErrors({
        outcome: "TO:FAL",
        failureMode: { code: "FM:EXE" },
        insights: [{ statement: "execution broke" }],
      }),
    ).toEqual([]);
    expect(trialHistoryErrors({ outcome: "TO:PAR", insights: [] })).toEqual([]);
  });
});

describe("FRAME DM-6 monitor", () => {
  it("keeps watches pending when only weak observation evidence is present", () => {
    expect(
      monitorWatches({
        watches: [
          {
            id: "W-weak",
            effect: "solves-problem",
            status: "pending",
            affects: { claimId: "claim-1" },
          },
        ],
        observations: [
          { id: "O-heuristic", watchId: "W-weak", evidenceType: "E:HEU" },
          { id: "O-empty", watchId: "W-weak", evidenceType: "E:NIL" },
        ],
      }),
    ).toEqual({
      triggered: [],
      frontierDeltas: [],
      verdictDeltas: [],
      factDeltas: [],
      pending: ["W-weak"],
    });
  });

  it("emits deterministic deltas for strong monitor evidence", () => {
    expect(
      monitorWatches({
        watches: [
          {
            id: "W-frontier",
            effect: "advances-frontier",
            status: "pending",
            affects: { directionId: "CONS-1" },
            resultingStatus: "FR:VIA",
          },
          {
            id: "W-solved",
            effect: "solves-problem",
            status: "pending",
            affects: { claimId: "claim-1" },
          },
          {
            id: "W-fact",
            effect: "confirms-fact",
            status: "pending",
            affects: { factId: "fact-1" },
          },
          {
            id: "W-dismissed",
            effect: "excludes-direction",
            status: "dismissed",
            affects: { directionId: "CONS-2" },
          },
        ],
        observations: [
          { id: "O-frontier", watchId: "W-frontier", evidenceType: "E:CMP" },
          { id: "O-solved", watchId: "W-solved", evidenceType: "E:REF" },
          { id: "O-fact", watchId: "W-fact", evidenceType: "E:PRF" },
          { id: "O-dismissed", watchId: "W-dismissed", evidenceType: "E:CMP" },
        ],
      }),
    ).toEqual({
      triggered: [
        {
          watchId: "W-frontier",
          effect: "advances-frontier",
          evidenceType: "E:CMP",
          affects: { directionId: "CONS-1" },
        },
        {
          watchId: "W-solved",
          effect: "solves-problem",
          evidenceType: "E:REF",
          affects: { claimId: "claim-1" },
        },
        {
          watchId: "W-fact",
          effect: "confirms-fact",
          evidenceType: "E:PRF",
          affects: { factId: "fact-1" },
        },
      ],
      frontierDeltas: [{ directionId: "CONS-1", status: "FR:VIA", basis: "W-frontier" }],
      verdictDeltas: [{ claimId: "claim-1", verdict: "V:SOL", basis: "W-solved" }],
      factDeltas: [{ factId: "fact-1", provisional: false, basis: "W-fact" }],
      pending: [],
    });
  });
});

describe("FRAME verification law", () => {
  it("requires evidence of strength ≥ medium for verified claims (frame-vocabulary §2)", () => {
    // weak (< medium) is rejected
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:HEU" }])).toEqual([
      "VRF requires evidence of strength ≥ medium ({E:PRF,E:CMP,E:ENM,E:REF,E:DRV,E:WIT})",
    ]);
    // strongest/strong/medium-strong qualify
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:CMP" }])).toEqual([]);
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:REF" }])).toEqual([]);
    // the two "medium" types — E:DRV and E:WIT — now qualify, matching the vocabulary
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:DRV" }])).toEqual([]);
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:WIT" }])).toEqual([]);
  });

  it("requires counter-evidence for refuted claims and derivation evidence for derived claims", () => {
    expect(assertClaimEvidenceConsistency({ qualityStatus: "RFT" }, [{ evidenceType: "E:PRF" }])).toEqual([
      "RFT requires counter-evidence (E:CTR)",
    ]);
    expect(assertClaimEvidenceConsistency({ qualityStatus: "RFT" }, [{ evidenceType: "E:CTR" }])).toEqual([]);
    expect(assertClaimEvidenceConsistency({ qualityStatus: "DRV" }, [{ evidenceType: "E:HEU" }])).toEqual([
      "DRV requires derivation evidence (E:DRV) or stronger",
    ]);
    expect(assertClaimEvidenceConsistency({ qualityStatus: "DRV" }, [{ evidenceType: "E:DRV" }])).toEqual([]);
  });
});

describe("FRAME claim DAG invariant", () => {
  it("rejects cycles over implies and depends_on edges only", () => {
    expect(
      assertClaimDagAcyclic([
        { fromClaimId: "a", toClaimId: "b", type: "implies" },
        { fromClaimId: "b", toClaimId: "c", type: "depends_on" },
        { fromClaimId: "c", toClaimId: "a", type: "implies" },
      ]),
    ).toEqual([expect.stringContaining("cycle")]);
    expect(
      assertClaimDagAcyclic([
        { fromClaimId: "a", toClaimId: "b", type: "supports" },
        { fromClaimId: "b", toClaimId: "a", type: "supports" },
      ]),
    ).toEqual([]);
  });
});

describe("FRAME clause confidence", () => {
  it("computes problem confidence from verdict-critical clauses", () => {
    expect(
      frameConfidenceFromClauses([
        { status: "CS:SAT", verdictCritical: true },
        { status: "CS:UCK", verdictCritical: true },
        { status: "CS:VIO", verdictCritical: false },
      ]),
    ).toEqual({ confidence: 0.5, solInvalidated: false, critical: 2, satisfied: 1 });
  });

  it("invalidates solved verdicts when a verdict-critical clause is violated", () => {
    expect(
      frameConfidenceFromClauses([
        { status: "CS:SAT", verdictCritical: true },
        { status: "CS:VIO", verdictCritical: true },
      ]),
    ).toMatchObject({ confidence: 0.5, solInvalidated: true });
  });

  it("defaults only universal/existential/postcondition clauses to verdict-critical", () => {
    expect(defaultVerdictCritical("CL:UNV")).toBe(true);
    expect(defaultVerdictCritical("CL:EXT")).toBe(true);
    expect(defaultVerdictCritical("CL:POST")).toBe(true);
    expect(defaultVerdictCritical("CL:INV")).toBe(false);
    expect(defaultVerdictCritical("CL:PRE")).toBe(false);
  });

  it("derives problem verdicts from critical clause statuses", () => {
    expect(
      deriveProblemVerdictFromClauses(
        [
          { status: "CS:SAT", verdictCritical: true },
          { status: "CS:SAT", verdictCritical: true },
          { status: "CS:VIO", verdictCritical: false },
        ],
        null,
        true, // GT-3 fired (frame-method §3.1)
      ),
    ).toMatchObject({ problemVerdict: "V:SOL", verdictConfidence: 1, solInvalidated: false });

    // Same clause state without the GT-3 gate: the strongest lawful verdict is
    // V:RUV, with the basis naming the missing gate.
    const ungated = deriveProblemVerdictFromClauses([
      { status: "CS:SAT", verdictCritical: true },
      { status: "CS:SAT", verdictCritical: true },
    ]);
    expect(ungated.problemVerdict).toBe("V:RUV");
    expect(ungated.verdictBasis).toContain("GT-3");

    expect(
      deriveProblemVerdictFromClauses([
        { status: "CS:SAT", verdictCritical: true },
        { status: "CS:UCK", verdictCritical: true },
      ]),
    ).toMatchObject({ problemVerdict: "V:RUV", verdictConfidence: 0.5, solInvalidated: false });

    expect(
      deriveProblemVerdictFromClauses([
        { status: "CS:SAT", verdictCritical: true },
        { status: "CS:VIO", verdictCritical: true },
      ]),
    ).toMatchObject({ problemVerdict: "V:UNA", verdictConfidence: 0.5, solInvalidated: true });
  });

  it("rejects solved verdicts without full confidence and no violated critical clauses", () => {
    expect(problemVerdictErrors({ problemVerdict: "V:SOL", verdictConfidence: "0.99" })).toContain(
      "V:SOL requires verdictConfidence 1.0",
    );
    expect(problemVerdictErrors({ problemVerdict: "V:SOL", verdictConfidence: 1, solInvalidated: true })).toContain(
      "V:SOL is invalid when any verdict-critical clause is CS:VIO",
    );
    expect(problemVerdictErrors({ problemVerdict: "V:RUV", verdictConfidence: 0 })).toEqual([]);
  });
});

// Option A — judgment verdicts (V:IMP/V:ENC/V:OPN) are first-class and gated.
// Restores the EPCL entailment gate (AX-7, RULE V-3/V-7/V-9, §5.4 VU-2) that the
// FRAME vocabulary dropped: these verdicts were enum-legal but unvalidated and
// non-durable. PALS's Law — an existence/impossibility verdict carries no
// evidence by default, so it MUST be gated before storage.
describe("judgment-verdict gate (EPCL entailment gate restored)", () => {
  it("classifies only V:IMP/V:ENC/V:OPN as judgment verdicts", () => {
    expect(isJudgmentVerdict("V:IMP")).toBe(true);
    expect(isJudgmentVerdict("V:ENC")).toBe(true);
    expect(isJudgmentVerdict("V:OPN")).toBe(true);
    expect(isJudgmentVerdict("V:SOL")).toBe(false);
    expect(isJudgmentVerdict("V:RUV")).toBe(false);
    expect(isJudgmentVerdict("V:UNA")).toBe(false);
  });

  describe("V:OPN — requires ≥1 reference (EPCL RULE V-7)", () => {
    it("rejects V:OPN with no references", () => {
      expect(problemVerdictErrors({ problemVerdict: "V:OPN", openReferenceCount: 0 })).toContain(
        "V:OPN requires ≥1 reference establishing the problem is open (EPCL RULE V-7)",
      );
    });
    it("accepts V:OPN with at least one reference", () => {
      expect(problemVerdictErrors({ problemVerdict: "V:OPN", openReferenceCount: 2 })).toEqual([]);
    });
  });

  describe("V:IMP — requires a complete impossibility provenance (EPCL RULE V-3/P-1)", () => {
    it("rejects V:IMP with no cited theorem", () => {
      expect(
        problemVerdictErrors({ problemVerdict: "V:IMP", impossibilityProvenance: null }),
      ).toContain("V:IMP requires a cited impossibility theorem (EPCL RULE V-3/P-1)");
    });
    it("rejects V:IMP when provenance is missing authors/year/statement", () => {
      const errors = problemVerdictErrors({
        problemVerdict: "V:IMP",
        impossibilityProvenance: { citedWork: true, authors: false, year: false, statement: false },
      });
      expect(errors).toContain("V:IMP provenance requires authors (EPCL E-4)");
      expect(errors).toContain("V:IMP provenance requires a year (EPCL E-4)");
      expect(errors).toContain("V:IMP provenance requires a formal statement (EPCL P-1)");
    });
    it("accepts V:IMP with a complete provenance", () => {
      expect(
        problemVerdictErrors({
          problemVerdict: "V:IMP",
          impossibilityProvenance: { citedWork: true, authors: true, year: true, statement: true },
        }),
      ).toEqual([]);
    });
  });

  describe("V:ENC — requires existence proof covering the parameter range (EPCL RULE V-9/VU-2)", () => {
    const cover = (over: Record<string, unknown> = {}) =>
      problemVerdictErrors({
        problemVerdict: "V:ENC",
        existenceCoverage: {
          proofPresent: true,
          proofParameterRange: "all n ≥ 1",
          problemParameterRange: "n = 4",
          coversParameterRange: true,
          proofVerified: true,
          ...over,
        },
      });

    it("rejects V:ENC with no existence proof", () => {
      expect(problemVerdictErrors({ problemVerdict: "V:ENC", existenceCoverage: null })).toContain(
        "V:ENC requires a cited existence proof (EPCL RULE V-9)",
      );
    });
    it("rejects V:ENC when the proof's parameterRange is absent", () => {
      expect(cover({ proofParameterRange: null })).toContain(
        "V:ENC requires the existence proof's parameterRange (EPCL §7.1)",
      );
    });
    it("rejects V:ENC when the problem's parameterRange is absent", () => {
      expect(cover({ problemParameterRange: "" })).toContain(
        "V:ENC requires the problem's parameterRange to compare against (EPCL RULE V-9)",
      );
    });
    it("rejects V:ENC when coverage is not explicitly asserted — keyword presence is not entailment", () => {
      expect(cover({ coversParameterRange: false })).toContain(
        "V:ENC requires an explicit coversParameterRange assertion — keyword presence is not entailment (EPCL AX-7/VU-2)",
      );
      expect(cover({ coversParameterRange: null })).toContain(
        "V:ENC requires an explicit coversParameterRange assertion — keyword presence is not entailment (EPCL AX-7/VU-2)",
      );
    });
    it("rejects V:ENC when the existence proof is not verified/confirmable", () => {
      expect(cover({ proofVerified: false })).toContain(
        "V:ENC requires the existence proof to be verified or independently confirmable (EPCL VU-2c)",
      );
    });
    it("accepts V:ENC when proof present, both ranges stated, coverage asserted, proof verified", () => {
      expect(cover()).toEqual([]);
    });
  });

  it("still treats V:RUV/V:UNA as always valid regardless of judgment context", () => {
    expect(problemVerdictErrors({ problemVerdict: "V:UNA" })).toEqual([]);
    expect(problemVerdictErrors({ problemVerdict: "V:RUV", verdictConfidence: 0.3 })).toEqual([]);
  });
});

describe("deriveProblemVerdictFromClauses — preserves asserted judgment verdicts", () => {
  it("preserves a stored V:IMP/V:ENC/V:OPN when clauses do not constitute a full solution", () => {
    for (const v of ["V:IMP", "V:ENC", "V:OPN"] as const) {
      const r = deriveProblemVerdictFromClauses(
        [{ status: "CS:UCK", verdictCritical: true }],
        v,
      );
      expect(r.problemVerdict).toBe(v);
      expect(r.verdictBasis).toContain(`preserved ${v}`);
    }
  });

  it("preserves a judgment verdict even when there are zero critical clauses", () => {
    expect(deriveProblemVerdictFromClauses([], "V:OPN").problemVerdict).toBe("V:OPN");
  });

  it("lets a complete verified solution (confidence 1.0) dominate a stored judgment verdict", () => {
    const r = deriveProblemVerdictFromClauses(
      [{ status: "CS:SAT", verdictCritical: true }],
      "V:IMP",
      true, // GT-3 fired — without it the judgment verdict is preserved instead
    );
    expect(r.problemVerdict).toBe("V:SOL");
    expect(r.verdictConfidence).toBe(1);
    // Complete clauses but no GT-3: the judgment verdict survives.
    expect(
      deriveProblemVerdictFromClauses([{ status: "CS:SAT", verdictCritical: true }], "V:IMP").problemVerdict,
    ).toBe("V:IMP");
  });

  it("does not preserve a non-judgment current verdict (V:SOL/V:RUV/V:UNA recompute from clauses)", () => {
    expect(
      deriveProblemVerdictFromClauses([{ status: "CS:UCK", verdictCritical: true }], "V:SOL").problemVerdict,
    ).toBe("V:RUV");
    expect(deriveProblemVerdictFromClauses([], "V:UNA").problemVerdict).toBe("V:UNA");
  });

  it("is backward compatible when no current verdict is supplied", () => {
    expect(deriveProblemVerdictFromClauses([{ status: "CS:UCK", verdictCritical: true }]).problemVerdict).toBe(
      "V:RUV",
    );
  });
});

describe("BCP-VOCAB — breakthrough classification of attacks", () => {
  it("exposes the operational-core code families, partitioning the BCP operators", () => {
    expect(STRUCTURAL_OPERATORS).toEqual(["SBO-1", "SBO-2", "SBO-3", "SBO-4", "SBO-5", "SBO-6", "SBO-7"]);
    expect(GENERATIVE_OPERATORS).toEqual(["GBO-1", "GBO-2"]);
    expect(ASSIGNMENT_STATUSES).toEqual(["VRF", "DRV", "CNJ", "DISPUTED"]);
    expect(CLASSIFICATION_LABELS).toEqual(["CL:PRI", "CL:SEC", "CL:GEN", "CL:UNC", "CL:DIS"]);
    expect(MBC_CONDITIONS).toEqual(["MBC-1", "MBC-2", "MBC-3", "MBC-4"]);
    expect(NQ_CODES).toEqual(["NQ:WFR", "NQ:CNF", "NQ:ENG", "NQ:REF"]);
  });

  it("accepts a well-formed, qualifying classification", () => {
    expect(breakthroughClassificationErrors(validClassification())).toEqual([]);
  });

  it("CL-1/AX-B5/AP-B3: rejects a GBO (or any non-SBO) as the primary operator", () => {
    const c = validClassification();
    c.primary.operator = "GBO-1";
    expect(breakthroughClassificationErrors(c)).toEqual([
      expect.stringContaining("primary operator must be a structural operator"),
    ]);
  });

  it("GO-4: a classified attack requires a primary SBO", () => {
    const c = validClassification();
    c.primary.operator = "";
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("requires a primary SBO"),
    );
  });

  it("CL-6: rejects a non-GBO in the generative slot", () => {
    const c = validClassification();
    c.generative = [{ operator: "SBO-2", status: "CNJ" }];
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("generative operator must be a generative operator"),
    );
  });

  it("GO-3/AP-B9: rejects a GBO-2 generative entry asserted as VRF", () => {
    const c = validClassification();
    c.generative = [{ operator: "GBO-2", status: "VRF" }];
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("GBO-2 generative entry may not have status VRF"),
    );
  });

  it("AP-B4: a qualifying breakthrough must not carry an nqCode", () => {
    const c = validClassification();
    c.nqCode = "NQ:REF";
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("must not carry an nqCode"),
    );
  });

  it("AP-B4: a non-qualifying attack requires an nqCode and derives qualifies=false", () => {
    const c = validClassification();
    c.mbcCheck["MBC-4"] = false;
    c.qualifies = false;
    // missing nqCode → error
    expect(breakthroughClassificationErrors(c)).toContainEqual(expect.stringContaining("requires an nqCode"));
    // with a valid nqCode → clean
    c.nqCode = "NQ:REF";
    expect(breakthroughClassificationErrors(c)).toEqual([]);
  });

  it("accepts a negative example: no layer transformed, no primary SBO, just an nqCode", () => {
    // A within-framework search (e.g. extending verified coverage) is a successful
    // attack that is not a paradigm breakthrough — BCP's negative-example template
    // assigns no operator. GO-4 must not force a primary here.
    expect(
      breakthroughClassificationErrors({
        primary: null,
        generative: [],
        mbcCheck: { "MBC-1": false, "MBC-2": false, "MBC-3": false, "MBC-4": false },
        qualifies: false,
        nqCode: "NQ:WFR",
      }),
    ).toEqual([]);
  });

  it("derived qualifies may not contradict the MBC-1..4 conjunction", () => {
    const c = validClassification();
    c.mbcCheck["MBC-2"] = false;
    c.nqCode = "NQ:WFR";
    c.qualifies = true; // lie: a false condition cannot qualify
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("must equal the MBC-1..4 conjunction"),
    );
  });

  it("requires all four MBC conditions to be present as booleans", () => {
    const c = validClassification();
    delete (c.mbcCheck as Record<string, unknown>)["MBC-3"];
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("missing/invalid: MBC-3"),
    );
  });

  it("CL-4: a CNJ primary must list the alternative reading", () => {
    const c = validClassification();
    c.primary.status = "CNJ";
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("CNJ primary assignment requires ≥1 disputedAlternatives"),
    );
    c.disputedAlternatives = ["SBO-6 (constraint relaxation) if the reduction is read as broadening the feasible set"];
    expect(breakthroughClassificationErrors(c)).toEqual([]);
  });

  it("CL:DIS is always valid but must name the competing readings, and may omit a primary", () => {
    const c = validClassification();
    c.classificationLabel = "CL:DIS";
    c.disputed = true;
    c.primary.operator = ""; // no single load-bearing move
    // no alternatives → error
    expect(breakthroughClassificationErrors(c)).toContainEqual(
      expect.stringContaining("requires ≥1 disputedAlternatives"),
    );
    c.disputedAlternatives = ["SBO-4 representation shift", "SBO-6 constraint relaxation"];
    expect(breakthroughClassificationErrors(c)).toEqual([]);
  });

  it("CL:UNC is a placeholder: no operator/MBC obligations, but must not assert a primary", () => {
    expect(breakthroughClassificationErrors({ classificationLabel: "CL:UNC" })).toEqual([]);
    expect(
      breakthroughClassificationErrors({ classificationLabel: "CL:UNC", primary: { operator: "SBO-4" } }),
    ).toContainEqual(expect.stringContaining("CL:UNC (unclassified) must not carry a primary operator"));
  });
});
