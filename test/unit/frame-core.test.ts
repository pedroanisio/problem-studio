import { describe, expect, it } from "vitest";

import {
  ANY_OPERATORS,
  assertClaimDagAcyclic,
  assertClaimEvidenceConsistency,
  assertStableAtSessionBoundary,
  canonicalClaimStateFromLifecycle,
  claimStateErrors,
  defaultVerdictCritical,
  deriveFrontier,
  deriveProblemVerdictFromClauses,
  EVIDENCE_TYPES,
  frameConfidenceFromClauses,
  frameConfidenceLevel,
  frameLifecycleLabel,
  monitorWatches,
  normalizeClaimState,
  problemVerdictErrors,
  trialHistoryErrors,
  trialToFrontierStatus,
} from "../../src/domain/frame-core.js";

describe("FRAME build-2 vocabulary constants", () => {
  it("accepts code artifacts as evidence without making them proof-grade by themselves", () => {
    expect(EVIDENCE_TYPES).toContain("E:COD");
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:COD" }])).toEqual([
      "VRF requires evidence in {E:PRF,E:CMP,E:ENM,E:REF}",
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
    expect(frameConfidenceLevel("RCL")).toBe("high");
    expect(frameConfidenceLevel("ASR")).toBe("high");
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
  it("requires proof/computation/enumeration/reference evidence for verified claims", () => {
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:HEU" }])).toEqual([
      "VRF requires evidence in {E:PRF,E:CMP,E:ENM,E:REF}",
    ]);
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:CMP" }])).toEqual([]);
    expect(assertClaimEvidenceConsistency({ qualityStatus: "VRF" }, [{ evidenceType: "E:REF" }])).toEqual([]);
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
      deriveProblemVerdictFromClauses([
        { status: "CS:SAT", verdictCritical: true },
        { status: "CS:SAT", verdictCritical: true },
        { status: "CS:VIO", verdictCritical: false },
      ]),
    ).toMatchObject({ problemVerdict: "V:SOL", verdictConfidence: 1, solInvalidated: false });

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
