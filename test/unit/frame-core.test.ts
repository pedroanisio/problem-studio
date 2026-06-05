import { describe, expect, it } from "vitest";

import {
  assertClaimDagAcyclic,
  assertClaimEvidenceConsistency,
  assertStableAtSessionBoundary,
  canonicalClaimStateFromLifecycle,
  claimStateErrors,
  frameConfidenceFromClauses,
  frameConfidenceLevel,
  frameLifecycleLabel,
  normalizeClaimState,
} from "../../src/domain/frame-core.js";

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
});
