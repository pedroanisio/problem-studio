// TDD (red) — A5: what a reconciliation run is ALLOWED to do about a finding.
//
// The policy is separated from the route for the same reason `planSweepDemotions`
// is: the decisions are the hard part, they are decidable from the findings
// alone, and they must be testable without standing up a ledger. Some of these
// states cannot even be built through the API — a cycle is refused by the write
// gate, which is exactly why a *detector* for it exists — so a route test could
// never reach the branch that decides what to do about one.
//
// Three policy decisions, each of which could go wrong in a way that damages
// the ledger:
//
//   1. Demote to OPN, never RFT. "Unsupported is not false." A claim whose
//      evidence was voided has lost its standing, not acquired a refutation.
//      Writing RFT would assert something the record does not support — the
//      same defect this whole plan exists to remove, in reverse.
//
//   2. Quarantine, not demote, when the defect is STRUCTURAL. A claim whose
//      premise nobody disposed is not itself unsupported; its SUPPORT is
//      inadmissible. ADR-0014's quarantine — unusable as a premise until
//      resolved — says exactly that and nothing more.
//
//   3. A cycle is REPORTED and nothing else. Every member is equally
//      implicated; picking one to demote is arbitrary, and demoting all of them
//      could empty a problem over a single bad edge.
import { describe, expect, it } from "vitest";

import { planReconciliation, type ReconcileAction } from "../../src/domain/reconcile.js";
import type { ConformanceFinding } from "../../src/domain/conformance.js";
import { LAW_REGISTRY } from "../../src/domain/laws.js";

const finding = (over: Partial<ConformanceFinding> = {}): ConformanceFinding => ({
  law: "C2",
  rule: "claim-evidence-law",
  subjectType: "claim",
  subjectId: "c1",
  affectedClaimId: "c1",
  detail: "stored VRF, but the record does not support it",
  observed: "VRF",
  ...over,
});

const actionsFor = (findings: ConformanceFinding[], posture: "report" | "enforce" = "enforce") =>
  planReconciliation(findings, posture).map((a: ReconcileAction) => a.action);

describe("A5 — the reconciliation policy", () => {
  it("plans nothing at all under the report posture", () => {
    // Decision I1. Report-only is the default because a false positive here
    // demotes real knowledge.
    const plan = planReconciliation([finding()], "report");
    expect(plan).toHaveLength(1);
    expect(plan[0].action).toBe("reported");
    expect(plan[0].affectedClaimId).toBe("c1");
  });

  describe("authoritative — the claim's own record does not support its status", () => {
    it("demotes a C2 evidence divergence", () => {
      expect(actionsFor([finding({ law: "C2", rule: "claim-evidence-law" })])).toEqual(["demoted"]);
    });

    it("demotes a missing verification record", () => {
      expect(actionsFor([finding({ law: "C2", rule: "claim-verification-record" })])).toEqual(["demoted"]);
    });

    it("demotes a claim whose only support was voided", () => {
      expect(
        actionsFor([finding({ law: "ADR-0011:evidence-lifecycle", rule: "evidence-void-terminal" })]),
      ).toEqual(["demoted"]);
    });

    it("demotes a claim below its declared strength floor", () => {
      expect(
        actionsFor([finding({ law: "ADR-0011:evidence-strength", rule: "min-strength-not-met" })]),
      ).toEqual(["demoted"]);
    });

    it("demotes to OPN and NEVER to RFT", () => {
      // The assertion that matters most in this file. Unsupported is not false.
      for (const law of ["C2", "ADR-0011:evidence-lifecycle", "ADR-0011:evidence-strength"] as const) {
        const plan = planReconciliation([finding({ law, rule: LAW_REGISTRY[law].rules[0] })], "enforce");
        expect(plan[0].demoteTo, `${law} must demote to OPN`).toBe("OPN");
        expect(plan[0].demoteTo).not.toBe("RFT");
      }
    });
  });

  describe("structural — the support is inadmissible, the claim is not disproved", () => {
    it("quarantines a claim resting on an undisposed premise", () => {
      expect(
        actionsFor([
          finding({
            law: "VISION:methodic-doubt",
            rule: "use-forces-disposition",
            subjectType: "justificationSet",
            subjectId: "j1",
            affectedClaimId: "holder",
            observed: null,
          }),
        ]),
      ).toEqual(["quarantined"]);
    });

    it("quarantines a claim whose set names no acting session", () => {
      expect(
        actionsFor([
          finding({
            law: "VISION:methodic-doubt",
            rule: "session-required",
            subjectType: "justificationSet",
            subjectId: "j1",
            affectedClaimId: "holder",
            observed: null,
          }),
        ]),
      ).toEqual(["quarantined"]);
    });

    it("quarantines a claim held up by a quarantined premise", () => {
      expect(
        actionsFor([
          finding({
            law: "VISION:contradiction",
            rule: "conflict-quarantine",
            subjectType: "claimRelationship",
            subjectId: "r1",
            affectedClaimId: "dependent",
            observed: null,
          }),
        ]),
      ).toEqual(["quarantined"]);
    });

    it("never demotes for a structural defect", () => {
      const plan = planReconciliation(
        [
          finding({
            law: "VISION:methodic-doubt",
            rule: "session-required",
            subjectType: "justificationSet",
            subjectId: "j1",
            affectedClaimId: "holder",
          }),
        ],
        "enforce",
      );
      expect(plan[0].demoteTo, "a structural defect says nothing about the claim's status").toBeNull();
    });
  });

  describe("a cycle is reported and nothing else", () => {
    it("takes no action on a relationship cycle", () => {
      expect(
        actionsFor([
          finding({
            law: "C5",
            rule: "claim-dag-acyclic",
            subjectType: "claimRelationship",
            subjectId: "c1 -> c2",
            affectedClaimId: null,
            observed: null,
          }),
        ]),
      ).toEqual(["reported"]);
    });

    it("takes no action on a justification cycle", () => {
      expect(
        actionsFor([
          finding({
            law: "C5",
            rule: "justification-acyclic",
            subjectType: "justificationSet",
            subjectId: "c1 -> c2",
            affectedClaimId: null,
            observed: null,
          }),
        ]),
      ).toEqual(["reported"]);
    });

    it("acts on nothing when there is no claim to act on, whatever the law", () => {
      // The general guard behind the cycle case: an action needs a target, and
      // inventing one would be worse than reporting.
      for (const law of ["C2", "C5", "VISION:methodic-doubt"] as const) {
        const plan = planReconciliation(
          [finding({ law, rule: LAW_REGISTRY[law].rules[0], affectedClaimId: null })],
          "enforce",
        );
        expect(plan[0].action, `${law} with no affected claim`).toBe("reported");
      }
    });
  });

  describe("the plan as a whole", () => {
    it("plans one action per finding, in the order given", () => {
      // A reconciliation run diffs against the previous one; reordering would
      // make every run look like it found something new.
      const findings = [
        finding({ subjectId: "c1", affectedClaimId: "c1" }),
        finding({ subjectId: "c2", affectedClaimId: "c2" }),
      ];
      const plan = planReconciliation(findings, "enforce");
      expect(plan.map((a) => a.affectedClaimId)).toEqual(["c1", "c2"]);
    });

    it("acts on a claim only ONCE even when several findings name it", () => {
      // Two findings about the same claim are one demotion. Acting twice would
      // write a second audit row for a state change that happened once.
      const plan = planReconciliation(
        [
          finding({ law: "C2", rule: "claim-evidence-law", affectedClaimId: "c1" }),
          finding({ law: "ADR-0011:evidence-strength", rule: "min-strength-not-met", affectedClaimId: "c1" }),
        ],
        "enforce",
      );
      expect(plan.filter((a) => a.action === "demoted")).toHaveLength(1);
      expect(plan.filter((a) => a.action === "reported")).toHaveLength(1);
    });

    it("prefers the DEMOTION when a claim has both an authoritative and a structural finding", () => {
      // Demotion is the stronger statement and subsumes quarantine: an OPN claim
      // cannot serve as a premise on the strength of a VRF it no longer has.
      const plan = planReconciliation(
        [
          finding({
            law: "VISION:methodic-doubt",
            rule: "session-required",
            subjectType: "justificationSet",
            subjectId: "j1",
            affectedClaimId: "c1",
          }),
          finding({ law: "C2", rule: "claim-evidence-law", affectedClaimId: "c1" }),
        ],
        "enforce",
      );
      expect(plan.filter((a) => a.action === "demoted")).toHaveLength(1);
      expect(plan.filter((a) => a.action === "quarantined")).toHaveLength(0);
    });

    it("REPORTS a law it has no policy for, rather than guessing", () => {
      // New laws arrive with detectors before anyone has decided what to do
      // about them. Inventing an action would be worse than saying nothing — a
      // wrong demotion damages the ledger, a missing one is visible in the
      // findings.
      const plan = planReconciliation(
        [
          finding({
            law: "ADR-0003:claim-transition-matrix",
            rule: "claim-transition-matrix",
            affectedClaimId: "c1",
          }),
        ],
        "enforce",
      );
      expect(plan[0].action).toBe("reported");
      expect(plan[0].demoteTo).toBeNull();
    });

    it("quarantines only ONCE when two structural findings name one claim", () => {
      const plan = planReconciliation(
        [
          finding({
            law: "VISION:methodic-doubt",
            rule: "session-required",
            subjectType: "justificationSet",
            subjectId: "j1",
            affectedClaimId: "c1",
          }),
          finding({
            law: "VISION:contradiction",
            rule: "conflict-quarantine",
            subjectType: "claimRelationship",
            subjectId: "r1",
            affectedClaimId: "c1",
          }),
        ],
        "enforce",
      );
      expect(plan.filter((a) => a.action === "quarantined")).toHaveLength(1);
      expect(plan.filter((a) => a.action === "reported")).toHaveLength(1);
    });

    it("is pure — the findings it is given are not mutated", () => {
      const findings = [finding()];
      const before = JSON.stringify(findings);
      planReconciliation(findings, "enforce");
      expect(JSON.stringify(findings)).toBe(before);
    });

    it("carries the law and rule through, so the audit row can name them", () => {
      const plan = planReconciliation([finding({ law: "C2", rule: "claim-evidence-law" })], "enforce");
      expect(plan[0].law).toBe("C2");
      expect(plan[0].rule).toBe("claim-evidence-law");
    });
  });
});
