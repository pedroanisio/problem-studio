// Gap-closure (SURFACE_GAP_AUDIT §4.5): the explicit claim transition relation
// T:(State, Event) → State′. The v1 contract (docs/adr/0003) constrains exactly
// two statuses beyond state legality — VRF exits only via refutation or
// supersession (Verification Law: trusted knowledge falls only to counter-
// evidence), RFT is terminal (corrections are new claims; append-only
// semantics) — and leaves every other status open pending a stronger spec.
import { describe, expect, it } from "vitest";

import {
  CLAIM_QUALITY_TRANSITIONS,
  claimTransitionErrors,
  assertClaimVerificationConsistency,
  QUALITY_STATUSES,
} from "../../src/domain/frame-core.js";
import { buildFrameVocabulary } from "../../src/application/frame/vocabulary.js";

const ACT = "ACT" as const;
const SUP = "SUP" as const;

describe("claim transition matrix (v1 behavioral contract)", () => {
  it("exports the matrix with VRF and RFT constrained and all other statuses open", () => {
    expect(CLAIM_QUALITY_TRANSITIONS.VRF).toEqual(["VRF", "RFT"]);
    expect(CLAIM_QUALITY_TRANSITIONS.RFT).toEqual(["RFT"]);
    for (const from of QUALITY_STATUSES) {
      if (from === "VRF" || from === "RFT") continue;
      expect(CLAIM_QUALITY_TRANSITIONS[from]).toEqual([...QUALITY_STATUSES]);
    }
  });

  it("permits open transitions between unverified statuses", () => {
    expect(claimTransitionErrors({ qualityStatus: "ASR", lifecyclePhase: ACT }, { qualityStatus: "VRF", lifecyclePhase: ACT })).toEqual([]);
    expect(claimTransitionErrors({ qualityStatus: "CNJ", lifecyclePhase: ACT }, { qualityStatus: "DRV", lifecyclePhase: ACT })).toEqual([]);
    expect(claimTransitionErrors({ qualityStatus: "UNK", lifecyclePhase: ACT }, { qualityStatus: "OPN", lifecyclePhase: ACT })).toEqual([]);
  });

  it("blocks VRF demotion on the active phase (only refutation or supersession exit VRF)", () => {
    const errs = claimTransitionErrors(
      { qualityStatus: "VRF", lifecyclePhase: ACT },
      { qualityStatus: "ASR", lifecyclePhase: ACT },
    );
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/VRF/);
  });

  it("permits VRF → RFT (refutation) and VRF identity", () => {
    expect(claimTransitionErrors({ qualityStatus: "VRF", lifecyclePhase: ACT }, { qualityStatus: "RFT", lifecyclePhase: SUP })).toEqual([]);
    expect(claimTransitionErrors({ qualityStatus: "VRF", lifecyclePhase: ACT }, { qualityStatus: "VRF", lifecyclePhase: ACT })).toEqual([]);
  });

  it("permits superseding a VRF claim (the append-only escape hatch)", () => {
    expect(claimTransitionErrors({ qualityStatus: "VRF", lifecyclePhase: ACT }, { qualityStatus: "ASR", lifecyclePhase: SUP })).toEqual([]);
  });

  it("treats RFT as terminal even under supersession", () => {
    const errs = claimTransitionErrors(
      { qualityStatus: "RFT", lifecyclePhase: SUP },
      { qualityStatus: "ASR", lifecyclePhase: SUP },
    );
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/RFT/);
    expect(claimTransitionErrors({ qualityStatus: "RFT", lifecyclePhase: SUP }, { qualityStatus: "RFT", lifecyclePhase: SUP })).toEqual([]);
  });

  it("exposes the matrix through the mechanized vocabulary so it cannot drift", () => {
    const vocabulary = buildFrameVocabulary() as { transitions?: Record<string, unknown> };
    expect(vocabulary.transitions).toBeDefined();
    expect((vocabulary.transitions as { claim_quality_status: Record<string, string[]> }).claim_quality_status.VRF).toEqual([
      "VRF",
      "RFT",
    ]);
  });
});

describe("verification-record law (Verification verifies Claim)", () => {
  it("rejects VRF without a passing verification record", () => {
    const errs = assertClaimVerificationConsistency({ qualityStatus: "VRF" }, []);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/verification/i);
  });

  it("rejects VRF when the only verification failed", () => {
    expect(assertClaimVerificationConsistency({ qualityStatus: "VRF" }, [{ result: false }])).toHaveLength(1);
  });

  it("accepts VRF with a passing verification and ignores non-VRF statuses", () => {
    expect(assertClaimVerificationConsistency({ qualityStatus: "VRF" }, [{ result: false }, { result: true }])).toEqual([]);
    expect(assertClaimVerificationConsistency({ qualityStatus: "ASR" }, [])).toEqual([]);
    expect(assertClaimVerificationConsistency({ qualityStatus: "RFT" }, [])).toEqual([]);
  });
});
