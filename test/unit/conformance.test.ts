// TDD (red) — A4: nothing reads the ledger back and asks whether it is legal.
//
// Every FRAME law is enforced on the way IN, at a gate in the HTTP write path.
// Nothing ever asks the opposite question: given what is stored right now, does
// the record still support what the rows claim? A gate that was added after a
// row was written, a bug that has since been fixed, a sweep that demoted a
// premise without re-checking its dependents, or a writer with a direct
// database connection — all four leave states no gate would admit today, and
// the system reports them as fact.
//
// The derivation is PURE and takes the record as data: no database, no
// transaction, no I/O. It is shaped like `planSweepDemotions`, which is already
// a pure planner the route executes — the same split, for the same reason: the
// hard part is decidable on a hand-built record and must be testable without
// standing up Postgres.
//
// Every divergence is keyed by A1's LawId, so a finding, a refusal and a metric
// all name the same rule. That shared vocabulary is what lets A7 assert
// gate↔detector parity at build time.
import { describe, expect, it } from "vitest";

import { DETECTED_LAWS, deriveConformance, type ConformanceRecord } from "../../src/domain/conformance.js";
import { LAW_REGISTRY, lawById } from "../../src/domain/laws.js";

/** The empty ledger. Every test starts here and adds exactly what it needs. */
const EMPTY: ConformanceRecord = {
  claims: [],
  evidence: [],
  verifications: [],
  relationships: [],
  justificationSets: [],
  sessionAssessments: [],
};

const claim = (over: Partial<ConformanceRecord["claims"][number]> = {}) => ({
  id: "c1",
  qualityStatus: "ASR",
  lifecyclePhase: "ACT",
  quarantined: false,
  minStrength: null,
  ...over,
});

const ev = (over: Partial<ConformanceRecord["evidence"][number]> = {}) => ({
  id: "e1",
  claimId: "c1",
  evidenceType: "E:PRF",
  strength: "checked",
  lifecycle: "valid",
  supports: true,
  ...over,
});

const lawsOf = (record: ConformanceRecord) => deriveConformance(record).map((f) => f.law);

describe("A4 — the conformance derivation", () => {
  it("reports nothing for an empty ledger", () => {
    expect(deriveConformance(EMPTY)).toEqual([]);
  });

  it("reports nothing for a record that satisfies every law it can decide", () => {
    // The false-positive guard. A detector that flags a legal ledger is worse
    // than no detector: it trains its reader to ignore it.
    const record: ConformanceRecord = {
      ...EMPTY,
      claims: [claim({ id: "c1", qualityStatus: "VRF" }), claim({ id: "c2", qualityStatus: "ASR" })],
      evidence: [ev({ id: "e1", claimId: "c1", evidenceType: "E:PRF" })],
      verifications: [{ id: "v1", claimId: "c1", result: true }],
      relationships: [{ id: "r1", fromClaimId: "c1", toClaimId: "c2", type: "depends_on" }],
      justificationSets: [{ id: "j1", claimId: "c1", members: ["c2"], frameSessionId: "s1" }],
      sessionAssessments: [{ id: "a1", frameSessionId: "s1", claimId: "c2", disposition: "accepted" }],
    };
    expect(deriveConformance(record)).toEqual([]);
  });

  describe("C2 — a proved status with no record behind it", () => {
    it("flags VRF with no qualifying evidence", () => {
      const record = { ...EMPTY, claims: [claim({ qualityStatus: "VRF" })] };
      const findings = deriveConformance(record);
      expect(findings).toHaveLength(1);
      expect(findings[0].law).toBe("C2");
      expect(findings[0].rule).toBe("claim-evidence-law");
      expect(findings[0].subjectId).toBe("c1");
    });

    it("flags VRF whose evidence is too WEAK, not merely absent", () => {
      // E:HEU is admissible evidence; it is simply not strong enough for VRF.
      // A detector that only checked for zero rows would call this clean.
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF" })],
        evidence: [ev({ evidenceType: "E:HEU" })],
        verifications: [{ id: "v1", claimId: "c1", result: true }],
      };
      expect(lawsOf(record)).toEqual(["C2"]);
    });

    it("flags VRF with qualifying evidence but NO passing verification", () => {
      // Evidence proves the claim CAN be verified; a verification row proves
      // someone did. Both clauses of C2 must be derived, not just the first.
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF" })],
        evidence: [ev({ evidenceType: "E:PRF" })],
      };
      const findings = deriveConformance(record);
      expect(findings).toHaveLength(1);
      expect(findings[0].rule).toBe("claim-verification-record");
    });

    it("does not accept a FAILING verification as a passing one", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF" })],
        evidence: [ev({ evidenceType: "E:PRF" })],
        verifications: [{ id: "v1", claimId: "c1", result: false }],
      };
      expect(lawsOf(record)).toEqual(["C2"]);
    });

    it("flags DRV with no derivation-grade evidence", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "DRV" })],
        evidence: [ev({ evidenceType: "E:HEU" })],
      };
      expect(lawsOf(record)).toEqual(["C2"]);
    });

    it("flags RFT with no contrary evidence", () => {
      // Refuted is a claim about the record too: something must have refuted it.
      const record = { ...EMPTY, claims: [claim({ qualityStatus: "RFT" })] };
      const findings = deriveConformance(record);
      expect(findings).toHaveLength(1);
      expect(findings[0].law).toBe("C2");
    });

    it("does NOT require a verification record for RFT", () => {
      // The verification clause is VRF-only. Demanding one of RFT would invent
      // a law the gate does not enforce — the exact asymmetry A7 exists to catch.
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "RFT" })],
        evidence: [ev({ evidenceType: "E:CTR" })],
      };
      expect(deriveConformance(record)).toEqual([]);
    });

    it("leaves unproved statuses alone — ASR/CNJ/OPN/UNK need no evidence", () => {
      const record = {
        ...EMPTY,
        claims: ["ASR", "CNJ", "OPN", "UNK", "RCL"].map((s, i) => claim({ id: `c${i}`, qualityStatus: s })),
      };
      expect(deriveConformance(record)).toEqual([]);
    });
  });

  describe("ADR-0011 — evidence that no longer supports what it did", () => {
    it("flags a proved claim whose ONLY support was voided", () => {
      // The state this system produces on its own: void the evidence and the
      // claim keeps its VRF until someone runs a sweep over that exact problem.
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF" })],
        evidence: [ev({ evidenceType: "E:PRF", lifecycle: "voided" })],
        verifications: [{ id: "v1", claimId: "c1", result: true }],
      };
      const findings = deriveConformance(record);
      expect(findings.map((f) => f.law)).toContain("ADR-0011:evidence-lifecycle");
      expect(findings.find((f) => f.law === "ADR-0011:evidence-lifecycle")!.rule).toBe(
        "evidence-void-terminal",
      );
    });

    it("does not flag a proved claim that still has ONE valid support", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF" })],
        evidence: [
          ev({ id: "e1", evidenceType: "E:PRF", lifecycle: "voided" }),
          ev({ id: "e2", evidenceType: "E:PRF", lifecycle: "valid" }),
        ],
        verifications: [{ id: "v1", claimId: "c1", result: true }],
      };
      expect(deriveConformance(record)).toEqual([]);
    });

    it("does not treat a claim with ZERO evidence rows as voided", () => {
      // Absence of rows is not a voiding event — that case is C2's, and
      // double-reporting it would make the two laws' counts meaningless.
      const record = { ...EMPTY, claims: [claim({ qualityStatus: "VRF" })] };
      expect(lawsOf(record)).toEqual(["C2"]);
    });

    it("flags a claim whose best valid support is below its declared minStrength", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF", minStrength: "witnessed" })],
        evidence: [ev({ evidenceType: "E:PRF", strength: "cited" })],
        verifications: [{ id: "v1", claimId: "c1", result: true }],
      };
      const findings = deriveConformance(record);
      expect(findings.map((f) => f.law)).toContain("ADR-0011:evidence-strength");
      expect(findings.find((f) => f.law === "ADR-0011:evidence-strength")!.rule).toBe(
        "min-strength-not-met",
      );
    });

    it("counts only VALID, SUPPORTING evidence toward the strength floor", () => {
      // A voided row and a contradicting row must not prop up a floor. This is
      // the gate's own rule (`supports === true && lifecycle !== 'voided'`), and
      // the detector reads it from the same predicate rather than restating it.
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF", minStrength: "witnessed" })],
        evidence: [
          ev({ id: "e1", evidenceType: "E:PRF", strength: "witnessed", lifecycle: "voided" }),
          ev({ id: "e2", evidenceType: "E:PRF", strength: "witnessed", supports: false }),
          ev({ id: "e3", evidenceType: "E:PRF", strength: "cited" }),
        ],
        verifications: [{ id: "v1", claimId: "c1", result: true }],
      };
      expect(lawsOf(record)).toContain("ADR-0011:evidence-strength");
    });

    it("does not apply a strength floor to a claim that declares none", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF", minStrength: null })],
        evidence: [ev({ evidenceType: "E:PRF", strength: "cited" })],
        verifications: [{ id: "v1", claimId: "c1", result: true }],
      };
      expect(deriveConformance(record)).toEqual([]);
    });
  });

  describe("C5 — support that closes a loop", () => {
    it("flags a cycle through depends_on", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        relationships: [
          { id: "r1", fromClaimId: "c1", toClaimId: "c2", type: "depends_on" },
          { id: "r2", fromClaimId: "c2", toClaimId: "c1", type: "depends_on" },
        ],
      };
      const findings = deriveConformance(record);
      expect(findings.map((f) => f.law)).toContain("C5");
      expect(findings.find((f) => f.law === "C5")!.rule).toBe("claim-dag-acyclic");
    });

    it("flags a cycle that only exists through JUSTIFICATION SETS", () => {
      // ADR-0012: explicit sets override implicit depends_on edges, so a ledger
      // can close a loop with no cyclic relationship row at all. A detector that
      // only walked relationships would report this ledger clean.
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        justificationSets: [
          { id: "j1", claimId: "c1", members: ["c2"], frameSessionId: "s1" },
          { id: "j2", claimId: "c2", members: ["c1"], frameSessionId: "s1" },
        ],
        sessionAssessments: [
          { id: "a1", frameSessionId: "s1", claimId: "c1", disposition: "accepted" },
          { id: "a2", frameSessionId: "s1", claimId: "c2", disposition: "accepted" },
        ],
      };
      const findings = deriveConformance(record);
      expect(findings.map((f) => f.law)).toContain("C5");
      expect(findings.find((f) => f.law === "C5")!.rule).toBe("justification-acyclic");
    });

    it("flags a claim that supports itself directly", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" })],
        justificationSets: [{ id: "j1", claimId: "c1", members: ["c1"], frameSessionId: "s1" }],
        sessionAssessments: [{ id: "a1", frameSessionId: "s1", claimId: "c1", disposition: "accepted" }],
      };
      expect(lawsOf(record)).toContain("C5");
    });

    it("does not call a DIAMOND a cycle", () => {
      // Two paths to the same premise is legal support, not circularity. The
      // classic false positive of a naive reachability walk.
      const record = {
        ...EMPTY,
        claims: ["c1", "c2", "c3", "c4"].map((id) => claim({ id })),
        relationships: [
          { id: "r1", fromClaimId: "c1", toClaimId: "c2", type: "depends_on" },
          { id: "r2", fromClaimId: "c1", toClaimId: "c3", type: "depends_on" },
          { id: "r3", fromClaimId: "c2", toClaimId: "c4", type: "depends_on" },
          { id: "r4", fromClaimId: "c3", toClaimId: "c4", type: "depends_on" },
        ],
      };
      expect(deriveConformance(record)).toEqual([]);
    });

    it("does not treat `contradicts` as a support edge", () => {
      // Recording a contradiction is how a quarantine gets resolved; if it
      // counted as support, every resolved conflict would read as a cycle.
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        relationships: [
          { id: "r1", fromClaimId: "c1", toClaimId: "c2", type: "contradicts" },
          { id: "r2", fromClaimId: "c2", toClaimId: "c1", type: "contradicts" },
        ],
      };
      expect(deriveConformance(record)).toEqual([]);
    });
  });

  describe("ADR-0021 — a premise nobody disposed", () => {
    it("flags a justification set with NO acting session", () => {
      // Pre-ADR-0021 rows are exactly this shape: the column was added nullable
      // with no backfill, because inventing provenance for historical rows would
      // have been worse than admitting the gap.
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        justificationSets: [{ id: "j1", claimId: "c1", members: ["c2"], frameSessionId: null }],
      };
      const findings = deriveConformance(record);
      expect(findings.map((f) => f.law)).toContain("VISION:methodic-doubt");
      expect(findings.find((f) => f.law === "VISION:methodic-doubt")!.rule).toBe("session-required");
    });

    it("flags a premise the acting session never accepted", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        justificationSets: [{ id: "j1", claimId: "c1", members: ["c2"], frameSessionId: "s1" }],
        sessionAssessments: [],
      };
      const findings = deriveConformance(record);
      expect(findings.find((f) => f.law === "VISION:methodic-doubt")!.rule).toBe(
        "use-forces-disposition",
      );
    });

    it("does not accept a CONTESTED disposition as acceptance", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        justificationSets: [{ id: "j1", claimId: "c1", members: ["c2"], frameSessionId: "s1" }],
        sessionAssessments: [{ id: "a1", frameSessionId: "s1", claimId: "c2", disposition: "contested" }],
      };
      expect(lawsOf(record)).toContain("VISION:methodic-doubt");
    });

    it("does not accept an acceptance from a DIFFERENT session", () => {
      // Disposition is session-relative by definition. Accepting it globally
      // would restore precisely the hole ADR-0021 closed.
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        justificationSets: [{ id: "j1", claimId: "c1", members: ["c2"], frameSessionId: "s1" }],
        sessionAssessments: [{ id: "a1", frameSessionId: "s2", claimId: "c2", disposition: "accepted" }],
      };
      expect(lawsOf(record)).toContain("VISION:methodic-doubt");
    });
  });

  describe("ADR-0014 — a quarantined claim still holding something up", () => {
    it("flags a quarantined claim serving as a premise", () => {
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2", quarantined: true })],
        justificationSets: [{ id: "j1", claimId: "c1", members: ["c2"], frameSessionId: "s1" }],
        sessionAssessments: [{ id: "a1", frameSessionId: "s1", claimId: "c2", disposition: "accepted" }],
      };
      const findings = deriveConformance(record);
      expect(findings.map((f) => f.law)).toContain("VISION:contradiction");
      expect(findings.find((f) => f.law === "VISION:contradiction")!.rule).toBe("conflict-quarantine");
    });

    it("reaches a premise held through a depends_on edge, not only a set", () => {
      // ADR-0012 derives an implicit set from depends_on edges, so the gate
      // covers both paths. A detector blind to edges would miss half of them.
      const record = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2", quarantined: true })],
        relationships: [{ id: "r1", fromClaimId: "c1", toClaimId: "c2", type: "depends_on" }],
      };
      expect(lawsOf(record)).toContain("VISION:contradiction");
    });

    it("does not flag a quarantined claim that supports nothing", () => {
      const record = { ...EMPTY, claims: [claim({ id: "c1", quarantined: true })] };
      expect(deriveConformance(record)).toEqual([]);
    });
  });

  describe("the shape of a finding", () => {
    it("carries the law, the rule, the subject and a human-readable detail", () => {
      const findings = deriveConformance({ ...EMPTY, claims: [claim({ qualityStatus: "VRF" })] });
      const f = findings[0];
      expect(f.law).toBe("C2");
      expect(f.rule).toBe("claim-evidence-law");
      expect(f.subjectType).toBe("claim");
      expect(f.subjectId).toBe("c1");
      expect(f.detail.length).toBeGreaterThan(0);
      // The stored value that disagrees with the record — what a reconciliation
      // run demotes FROM, and what an operator reads to judge the call.
      expect(f.observed).toBe("VRF");
    });

    it("names a law that exists in the registry, for every finding it can emit", () => {
      // The link that makes a finding, a refusal and a metric the same
      // vocabulary. A finding keyed by a law nobody can resolve is a finding
      // nobody can act on.
      const record: ConformanceRecord = {
        claims: [
          claim({ id: "c1", qualityStatus: "VRF" }),
          claim({ id: "c2", qualityStatus: "RFT" }),
          claim({ id: "c3", quarantined: true }),
          claim({ id: "c4", qualityStatus: "VRF", minStrength: "witnessed" }),
        ],
        evidence: [
          ev({ id: "e4", claimId: "c4", evidenceType: "E:PRF", strength: "cited" }),
          ev({ id: "e5", claimId: "c5", evidenceType: "E:PRF", lifecycle: "voided" }),
        ],
        verifications: [{ id: "v4", claimId: "c4", result: true }],
        relationships: [
          { id: "r1", fromClaimId: "c5", toClaimId: "c6", type: "depends_on" },
          { id: "r2", fromClaimId: "c6", toClaimId: "c5", type: "depends_on" },
        ],
        justificationSets: [{ id: "j1", claimId: "c1", members: ["c3"], frameSessionId: null }],
        sessionAssessments: [],
      };
      const findings = deriveConformance(record);
      expect(findings.length).toBeGreaterThan(3);
      for (const f of findings) {
        expect(lawById(f.law), `finding names unregistered law '${f.law}'`).toBeDefined();
        expect(
          LAW_REGISTRY[f.law].rules,
          `'${f.rule}' is not a declared rule of ${f.law}`,
        ).toContain(f.rule);
      }
    });

    it("names the CLAIM a finding is actionable against, which is not always the subject", () => {
      // A5 has to act on a claim. For a claim-subject finding that is the subject
      // itself; for a structural one it is the claim the broken structure holds
      // UP — the set's `claimId`, or a depends_on edge's `fromClaimId`. Without
      // this, reconciliation would have to re-derive the mapping and could
      // disagree with the derivation that produced the finding.
      const record: ConformanceRecord = {
        ...EMPTY,
        claims: [claim({ id: "holder" }), claim({ id: "premise" })],
        justificationSets: [{ id: "j1", claimId: "holder", members: ["premise"], frameSessionId: null }],
      };
      const finding = deriveConformance(record).find((f) => f.law === "VISION:methodic-doubt")!;
      expect(finding.subjectId, "the subject is the row that is wrong").toBe("j1");
      expect(finding.affectedClaimId, "the claim to act on is the one it holds up").toBe("holder");
    });

    it("names the depends_on SOURCE as the affected claim, not the premise", () => {
      // The edge `from -> to` makes `to` a premise OF `from`. It is `from` whose
      // support is defective, so quarantining `to` would punish the wrong claim.
      const record: ConformanceRecord = {
        ...EMPTY,
        claims: [claim({ id: "dependent" }), claim({ id: "bad-premise", quarantined: true })],
        relationships: [
          { id: "r1", fromClaimId: "dependent", toClaimId: "bad-premise", type: "depends_on" },
        ],
      };
      const finding = deriveConformance(record).find((f) => f.law === "VISION:contradiction")!;
      expect(finding.affectedClaimId).toBe("dependent");
    });

    it("leaves a CYCLE with no affected claim — every member is equally implicated", () => {
      // Deliberately null. Picking one claim out of a cycle to demote would be
      // arbitrary, and demoting all of them could empty a problem over one bad
      // edge. A cycle is reported and repaired by hand.
      const record: ConformanceRecord = {
        ...EMPTY,
        claims: [claim({ id: "c1" }), claim({ id: "c2" })],
        relationships: [
          { id: "r1", fromClaimId: "c1", toClaimId: "c2", type: "depends_on", frameSessionId: "s1" },
          { id: "r2", fromClaimId: "c2", toClaimId: "c1", type: "depends_on", frameSessionId: "s1" },
        ],
        sessionAssessments: [
          { id: "a1", frameSessionId: "s1", claimId: "c1", disposition: "accepted" },
          { id: "a2", frameSessionId: "s1", claimId: "c2", disposition: "accepted" },
        ],
      };
      for (const finding of deriveConformance(record).filter((f) => f.law === "C5")) {
        expect(finding.affectedClaimId).toBeNull();
      }
    });

    it("a claim-subject finding is actionable against itself", () => {
      const findings = deriveConformance({ ...EMPTY, claims: [claim({ qualityStatus: "VRF" })] });
      expect(findings[0].affectedClaimId).toBe("c1");
      expect(findings[0].affectedClaimId).toBe(findings[0].subjectId);
    });

    it("is deterministic — the same record derives the same findings in the same order", () => {
      // A reconciliation run diffs against the previous run. Nondeterministic
      // ordering would make every run look like it found something new.
      const record: ConformanceRecord = {
        ...EMPTY,
        claims: [claim({ id: "c3", qualityStatus: "VRF" }), claim({ id: "c1", qualityStatus: "RFT" })],
      };
      expect(JSON.stringify(deriveConformance(record))).toBe(JSON.stringify(deriveConformance(record)));
    });

    it("does not mutate the record it is given", () => {
      const record: ConformanceRecord = {
        ...EMPTY,
        claims: [claim({ qualityStatus: "VRF" })],
        evidence: [ev({ lifecycle: "voided" })],
      };
      const before = JSON.stringify(record);
      deriveConformance(record);
      expect(JSON.stringify(record)).toBe(before);
    });
  });

  describe("coverage is declared, not implied", () => {
    it("exposes exactly which laws it decides, so 'not reported' is readable", () => {
      // The bullet that keeps A6 honest: a report saying "no divergence" while
      // silently omitting nine unchecked laws is the same lie in a nicer format.
      expect(DETECTED_LAWS).toContain("C2");
      expect(DETECTED_LAWS).toContain("C5");
      expect(DETECTED_LAWS).toContain("VISION:methodic-doubt");
      expect(DETECTED_LAWS).toContain("VISION:contradiction");
      expect(DETECTED_LAWS).toContain("ADR-0011:evidence-lifecycle");
      expect(DETECTED_LAWS).toContain("ADR-0011:evidence-strength");
      for (const law of DETECTED_LAWS) expect(lawById(law)).toBeDefined();
    });
  });
});
