// Unit tests for the FRAME Phase 3 generativeness scorer (pure, no DB/model).
import { describe, it, expect } from "vitest";
import { scoreGenerativeness, type GenerativenessInput } from "../../src/domain/generativeness.js";

const empty: GenerativenessInput = { claims: [], relationships: [], findings: [], citations: [] };

describe("scoreGenerativeness", () => {
  it("returns an empty array when there are no hypotheses", () => {
    expect(scoreGenerativeness({ ...empty, claims: [{ id: "c1", kind: "empirical" }] })).toEqual([]);
  });

  it("computes a fully-measurable hypothesis across all five sub-scores", () => {
    const input: GenerativenessInput = {
      claims: [
        { id: "H", kind: "hypothesis" },
        { id: "H2", kind: "hypothesis" }, // a second hypothesis (denominator for compoundRate)
        { id: "P", kind: "postulate" },
        { id: "I", kind: "interpretive" }, // interpretive claim under H, derived from postulate P
        { id: "X", kind: "empirical" }, // another claim under H
        { id: "child", kind: "hypothesis" }, // child hypothesis of H
      ],
      relationships: [
        { fromClaimId: "I", toClaimId: "H", type: "supports" }, // I under H
        { fromClaimId: "X", toClaimId: "H", type: "depends_on" }, // X under H
        { fromClaimId: "child", toClaimId: "H", type: "depends_on" }, // child hypothesis under H
        { fromClaimId: "I", toClaimId: "P", type: "depends_on" }, // I derives from postulate P
      ],
      findings: [
        { testsHypothesisId: "H", outcome: "supports" },
        { testsHypothesisId: "H", outcome: "refutes" },
      ],
      citations: [
        { citingClaimId: "H", kind: "extends" }, // improving citation from H
        { citingClaimId: "X", kind: "cites-as-evidence" }, // non-improving
      ],
    };
    const [g] = scoreGenerativeness(input).filter((s) => s.hypothesisId === "H");

    // inputCoverage: claims under H = {I, X, child} = 3 / total claims 6
    expect(g.inputCoverage.value).toBeCloseTo(3 / 6, 6);
    // synthesisPower: interpretive under H = {I}; I derives from postulate → 1/1
    expect(g.synthesisPower.value).toBe(1);
    // frontierExpansion: findings testing H = 2, supporting = 1 → 0.5
    expect(g.frontierExpansion.value).toBe(0.5);
    // closureImprovement: citations from {H,I,X,child} = {H:extends, X:cites} = 2; improving = 1 → 0.5
    expect(g.closureImprovement.value).toBe(0.5);
    // compoundRate: child hypotheses of H = {child} = 1 / total hypotheses 3 (H,H2,child)
    expect(g.compoundRate.value).toBeCloseTo(1 / 3, 6);

    expect(g.availableSubScores).toBe(5);
    expect(g.partial).toBe(false);
    // total = 0.2*(0.5 + 1 + 0.5 + 0.5 + 1/3)
    expect(g.total).toBeCloseTo(0.2 * (3 / 6 + 1 + 0.5 + 0.5 + 1 / 3), 6);
  });

  it("reports null + a note (not 0) for sub-scores with no denominator, and marks partial", () => {
    const input: GenerativenessInput = {
      claims: [{ id: "H", kind: "hypothesis" }], // a lone hypothesis: no under-claims, findings, citations
      relationships: [],
      findings: [],
      citations: [],
    };
    const [g] = scoreGenerativeness(input);
    expect(g.frontierExpansion.value).toBeNull();
    expect(g.frontierExpansion.note).toMatch(/no findings/);
    expect(g.synthesisPower.value).toBeNull();
    expect(g.closureImprovement.value).toBeNull();
    // inputCoverage: 0 under / 1 total = 0 (measurable, not null)
    expect(g.inputCoverage.value).toBe(0);
    // compoundRate: 0 children / 1 hypothesis = 0 (measurable)
    expect(g.compoundRate.value).toBe(0);
    expect(g.availableSubScores).toBe(2);
    expect(g.partial).toBe(true);
    expect(g.total).toBe(0); // only the two measurable sub-scores, both 0
  });

  it("counts only child hypotheses (not all under-claims) for compoundRate", () => {
    const input: GenerativenessInput = {
      claims: [
        { id: "H", kind: "hypothesis" },
        { id: "h2", kind: "hypothesis" },
        { id: "e", kind: "empirical" },
      ],
      relationships: [
        { fromClaimId: "h2", toClaimId: "H", type: "depends_on" }, // child hypothesis
        { fromClaimId: "e", toClaimId: "H", type: "supports" }, // not a hypothesis
      ],
      findings: [],
      citations: [],
    };
    const g = scoreGenerativeness(input).find((s) => s.hypothesisId === "H")!;
    expect(g.compoundRate.numerator).toBe(1); // only h2
    expect(g.compoundRate.denominator).toBe(2); // H, h2
  });

  it("scores each hypothesis independently", () => {
    const input: GenerativenessInput = {
      claims: [
        { id: "A", kind: "hypothesis" },
        { id: "B", kind: "hypothesis" },
        { id: "x", kind: "empirical" },
      ],
      relationships: [{ fromClaimId: "x", toClaimId: "A", type: "supports" }],
      findings: [],
      citations: [],
    };
    const res = scoreGenerativeness(input);
    expect(res).toHaveLength(2);
    const a = res.find((s) => s.hypothesisId === "A")!;
    const b = res.find((s) => s.hypothesisId === "B")!;
    expect(a.inputCoverage.numerator).toBe(1); // x under A
    expect(b.inputCoverage.numerator).toBe(0); // nothing under B
  });
});
