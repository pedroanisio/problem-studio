// Unit tests for the FRAME Phase 3 "Next Researcher" brief builder (pure).
import { describe, it, expect } from "vitest";
import { buildProblemBrief, type BriefInput } from "../../src/domain/next-researcher-brief.js";

const base: BriefInput = {
  problemId: "p1",
  claims: [],
  relationships: [],
  findings: [],
  citations: [],
  disputes: [],
  limitations: [],
};

describe("buildProblemBrief", () => {
  it("projects proved/disproved/open, child hypotheses, and limitations per hypothesis", () => {
    const input: BriefInput = {
      ...base,
      claims: [
        { id: "H", kind: "hypothesis", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "proven", statement: "GR explains the shift." },
        { id: "child", kind: "hypothesis", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "asserted", statement: "Black holes exist." },
        { id: "X", kind: "empirical", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "asserted", statement: "Mercury precesses." },
      ],
      relationships: [
        { fromClaimId: "child", toClaimId: "H", type: "depends_on" }, // child hypothesis of H
        { fromClaimId: "X", toClaimId: "H", type: "supports" }, // unsettled dependent claim
      ],
      findings: [
        { testsHypothesisId: "H", outcome: "supports" },
        { testsHypothesisId: "H", outcome: "inconclusive" },
        { testsHypothesisId: "H", outcome: "refutes" },
      ],
      disputes: [{ claimId1: "H", claimId2: "X", outcome: "open" }],
      limitations: [
        { id: "l1", hypothesisId: "H", statement: "Ignores quantum gravity.", scope: "interpretive" },
        { id: "l2", hypothesisId: null, statement: "Problem-level caveat.", scope: null },
      ],
    };
    const brief = buildProblemBrief(input);
    expect(brief.hypothesisCount).toBe(2);
    const h = brief.hypotheses.find((x) => x.hypothesisId === "H")!;

    expect(h.proved).toEqual({ lifecycleProven: true, findingsSupporting: 1 });
    expect(h.disproved).toEqual({ lifecycleRefuted: false, findingsRefuting: 1 });
    expect(h.open.findingsInconclusive).toBe(1);
    expect(h.open.openDisputes).toBe(1);
    expect(h.open.dependentClaimsUnsettled).toBe(2); // child + X both asserted
    expect(h.childHypotheses).toEqual([{ id: "child", statement: "Black holes exist.", lifecycleStatus: "asserted" }]);
    expect(h.limitations).toEqual([{ id: "l1", statement: "Ignores quantum gravity.", scope: "interpretive" }]);
    expect(h.generativeness.total).toBeGreaterThan(0);

    // problem-level limitation (hypothesisId null) is surfaced separately
    expect(brief.problemLimitations).toEqual([{ id: "l2", statement: "Problem-level caveat.", scope: null }]);
  });

  it("returns an empty hypotheses list and surfaces problem-level limitations only", () => {
    const brief = buildProblemBrief({
      ...base,
      claims: [{ id: "e", kind: "empirical", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "asserted", statement: "x" }],
      limitations: [{ id: "l", hypothesisId: null, statement: "open question", scope: null }],
    });
    expect(brief.hypothesisCount).toBe(0);
    expect(brief.hypotheses).toEqual([]);
    expect(brief.problemLimitations).toHaveLength(1);
  });

  it("does not count a non-hypothesis dependent as a child hypothesis", () => {
    const brief = buildProblemBrief({
      ...base,
      claims: [
        { id: "H", kind: "hypothesis", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "asserted", statement: "h" },
        { id: "e", kind: "empirical", falsifier: "a concrete counterexample would refute this", lifecycleStatus: "proven", statement: "e" },
      ],
      relationships: [{ fromClaimId: "e", toClaimId: "H", type: "depends_on" }],
    });
    const h = brief.hypotheses[0];
    expect(h.childHypotheses).toEqual([]); // e is empirical, not a hypothesis
    expect(h.open.dependentClaimsUnsettled).toBe(0); // e is proven, not unsettled
  });
});
