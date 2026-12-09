// TDD (red) — ADR-0035: the three findings of the RH-artifact audit.
//
//   1. A problem's V:SOL was reachable from AUTHORED rows alone: a clause
//      flipped to CS:SAT by hand and a free-text GT-3 record. A verdict-critical
//      clause now counts as satisfied only while the claim it is bound to is
//      established, and only a GT-3 record naming a trial whose canary battery
//      passes in both directions can carry V:SOL.
//   2. The per-claim confidence band ranked ASR/RCL ("high") above DRV
//      ("moderate") although neither is admitted through an evidence gate.
//   3. An authored evidence strength could exceed what its evidence type
//      supports, and E:AUT ("authority without proof") defaulted to `checked`.
import { describe, expect, it } from "vitest";

import {
  bindClausesToClaims,
  clauseBackingProblem,
  deriveEvidenceStrength,
  deriveProblemVerdictFromClauses,
  evidenceStrengthCapErrors,
  frameConfidenceLevel,
  isSolutionGate,
  QUALITY_STATUSES,
} from "../../src/domain/frame-core.js";

const established = { id: "c1", qualityStatus: "VRF", lifecyclePhase: "ACT", lifecycleStatus: "proven", quarantined: false };

describe("ADR-0035 §1 — a verdict-critical clause is backed by an established claim", () => {
  const critical = { id: "k1", status: "CS:SAT" as const, verdictCritical: true, claimId: "c1" };

  it("accepts a clause bound to a VRF or DRV claim that is active and not quarantined", () => {
    expect(clauseBackingProblem(critical, established)).toBeNull();
    expect(clauseBackingProblem(critical, { ...established, qualityStatus: "DRV" })).toBeNull();
  });

  it("names why a clause is not backed", () => {
    expect(clauseBackingProblem({ ...critical, claimId: null }, undefined)).toBe("unbound");
    expect(clauseBackingProblem(critical, undefined)).toBe("claim-missing");
    expect(clauseBackingProblem(critical, { ...established, qualityStatus: "ASR" })).toBe("claim-not-established");
    expect(clauseBackingProblem(critical, { ...established, qualityStatus: "RCL" })).toBe("claim-not-established");
    expect(clauseBackingProblem(critical, { ...established, lifecyclePhase: "CTD" })).toBe("claim-not-established");
    expect(clauseBackingProblem(critical, { ...established, quarantined: true })).toBe("claim-quarantined");
    expect(clauseBackingProblem(critical, { ...established, qualityStatus: "RFT", lifecyclePhase: "SUP" })).toBe(
      "claim-invalid",
    );
    expect(clauseBackingProblem(critical, { ...established, lifecyclePhase: "SUP" })).toBe("claim-invalid");
    // dedup-review supersedes on the label without moving the phase.
    expect(clauseBackingProblem(critical, { ...established, lifecycleStatus: "superseded" })).toBe("claim-invalid");
  });

  it("binds only satisfied verdict-critical clauses; everything else passes through unchanged", () => {
    const rows = [
      { id: "a", status: "CS:SAT" as const, verdictCritical: false, claimId: null },
      { id: "b", status: "CS:UCK" as const, verdictCritical: true, claimId: null },
      { id: "c", status: "CS:VIO" as const, verdictCritical: true, claimId: null },
    ];
    const bound = bindClausesToClaims(rows, []);
    expect(bound.clauses.map((c) => c.status)).toEqual(["CS:SAT", "CS:UCK", "CS:VIO"]);
    expect(bound.unbacked).toEqual([]);
  });

  it("an unbacked CS:SAT counts as unchecked, and is reported with its reason", () => {
    const bound = bindClausesToClaims(
      [
        { id: "k1", status: "CS:SAT", verdictCritical: true, claimId: "c1" },
        { id: "k2", status: "CS:SAT", verdictCritical: true, claimId: null },
      ],
      [established],
    );
    expect(bound.clauses.map((c) => c.status)).toEqual(["CS:SAT", "CS:UCK"]);
    expect(bound.unbacked).toEqual([{ clauseId: "k2", reason: "unbound" }]);
  });

  it("a demoted bound claim takes the clause — and the verdict — down with it", () => {
    const clauses = [{ id: "k1", status: "CS:SAT" as const, verdictCritical: true, claimId: "c1" }];
    const proved = bindClausesToClaims(clauses, [established]);
    expect(deriveProblemVerdictFromClauses(proved.clauses, null, true, proved.unbacked.length).problemVerdict).toBe(
      "V:SOL",
    );
    const demoted = bindClausesToClaims(clauses, [{ ...established, qualityStatus: "OPN" }]);
    const derived = deriveProblemVerdictFromClauses(demoted.clauses, "V:SOL", true, demoted.unbacked.length);
    expect(derived.problemVerdict).toBe("V:RUV");
    expect(derived.verdictConfidence).toBe(0);
    expect(derived.verdictBasis).toContain("1 CS:SAT clause not backed by an established claim");
  });

  it("leaves the basis string unchanged when every satisfied clause is backed", () => {
    const derived = deriveProblemVerdictFromClauses([{ status: "CS:UCK", verdictCritical: true }], null, false, 0);
    expect(derived.verdictBasis).toBe("clauses:0/1 critical satisfied");
  });
});

describe("ADR-0035 §1 — only a canaried trial's GT-3 record can carry V:SOL", () => {
  const trial = {
    id: "t1",
    problemId: "p1",
    canaries: [
      { name: "accepts a known-good input", direction: "accept", passed: true },
      { name: "rejects a known-bad input", direction: "reject", passed: true },
    ],
  };
  const gate = { gate: "GT-3", problemId: "p1", trialId: "t1" };

  it("accepts a GT-3 record naming a trial of the same problem with a complete, passing battery", () => {
    expect(isSolutionGate(gate, trial)).toBe(true);
  });

  it("refuses a free-text GT-3 record, a missing trial, another problem's trial, and a thin or failing battery", () => {
    expect(isSolutionGate({ ...gate, trialId: null }, undefined)).toBe(false);
    expect(isSolutionGate(gate, undefined)).toBe(false);
    expect(isSolutionGate(gate, { ...trial, problemId: "p2" })).toBe(false);
    expect(isSolutionGate(gate, { ...trial, canaries: [trial.canaries[0]] })).toBe(false);
    expect(isSolutionGate(gate, { ...trial, canaries: null })).toBe(false);
    expect(
      isSolutionGate(gate, { ...trial, canaries: [trial.canaries[0], { ...trial.canaries[1], passed: false }] }),
    ).toBe(false);
  });

  it("a GT-2 record never qualifies, whatever it names", () => {
    expect(isSolutionGate({ ...gate, gate: "GT-2" }, trial)).toBe(false);
  });
});

describe("ADR-0035 §2 — the confidence band never ranks an ungated status above a gated one", () => {
  it("VRF and DRV, the only statuses an evidence gate admits, outrank every other", () => {
    expect(frameConfidenceLevel("VRF")).toBe("verified");
    expect(frameConfidenceLevel("DRV")).toBe("moderate");
    expect(frameConfidenceLevel("RCL")).toBe("low");
    expect(frameConfidenceLevel("ASR")).toBe("low");
    expect(frameConfidenceLevel("CNJ")).toBe("low");
    for (const q of ["UNK", "OPN", "RFT"] as const) expect(frameConfidenceLevel(q)).toBe("speculative");
  });

  it("no status maps to `high`: nothing the gates admit earns it from the status alone", () => {
    for (const q of QUALITY_STATUSES) expect(frameConfidenceLevel(q)).not.toBe("high");
  });
});

describe("ADR-0035 §3 — an authored strength may not exceed its evidence type's tier", () => {
  it("E:AUT (authority without proof) is a citation, not a rerun", () => {
    expect(deriveEvidenceStrength("E:AUT")).toBe("cited");
  });

  it("accepts the type's own tier, any weaker tier, and an absent strength", () => {
    expect(evidenceStrengthCapErrors("E:CMP", "checked")).toEqual([]);
    expect(evidenceStrengthCapErrors("E:CMP", "measured")).toEqual([]);
    expect(evidenceStrengthCapErrors("E:CMP", "cited")).toEqual([]);
    expect(evidenceStrengthCapErrors("E:PRF", "witnessed")).toEqual([]);
    expect(evidenceStrengthCapErrors("E:REF", null)).toEqual([]);
  });

  it("refuses a strength above the type's tier", () => {
    expect(evidenceStrengthCapErrors("E:REF", "checked")).toHaveLength(1);
    expect(evidenceStrengthCapErrors("E:REF", "measured")).toHaveLength(1);
    expect(evidenceStrengthCapErrors("E:CMP", "witnessed")).toHaveLength(1);
    expect(evidenceStrengthCapErrors("E:AUT", "checked")).toHaveLength(1);
  });

  it("refuses any strength on a type that carries none", () => {
    expect(evidenceStrengthCapErrors("E:HEU", "cited")).toHaveLength(1);
    expect(evidenceStrengthCapErrors("E:NIL", "cited")).toHaveLength(1);
  });
});
