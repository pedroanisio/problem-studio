// Unit tests for the FRAME §8 metrics computation (pure).
import { describe, it, expect } from "vitest";
import { computeProblemMetrics, type MetricsInput } from "../../src/domain/problem-metrics.js";

const base: MetricsInput = { claims: [], factCount: 0, evidenceCount: 0, limitations: [], dedupVerdicts: [] };

describe("computeProblemMetrics", () => {
  it("computes dedup precision-proxy / false-positive rate over resolved verdicts", () => {
    const m = computeProblemMetrics({
      ...base,
      dedupVerdicts: [
        { reviewOutcome: "merged" },
        { reviewOutcome: "merged" },
        { reviewOutcome: "kept_distinct" }, // human override = "actually distinct"
        { reviewOutcome: null }, // pending
      ],
    });
    expect(m.deduplicationAccuracy.flaggedTotal).toBe(4);
    expect(m.deduplicationAccuracy.merged).toBe(2);
    expect(m.deduplicationAccuracy.keptDistinct).toBe(1);
    expect(m.deduplicationAccuracy.pending).toBe(1);
    expect(m.deduplicationAccuracy.precisionProxy).toBeCloseTo(2 / 3, 6); // merged / resolved
    expect(m.deduplicationAccuracy.falsePositiveRate).toBeCloseTo(1 / 3, 6);
    expect(m.deduplicationAccuracy.recall).toBeNull();
  });

  it("nulls precision/FP when nothing is resolved yet", () => {
    const m = computeProblemMetrics({ ...base, dedupVerdicts: [{ reviewOutcome: null }, { reviewOutcome: null }] });
    expect(m.deduplicationAccuracy.precisionProxy).toBeNull();
    expect(m.deduplicationAccuracy.falsePositiveRate).toBeNull();
    expect(m.deduplicationAccuracy.pending).toBe(2);
  });

  it("computes evidence density and limitation honesty", () => {
    const m = computeProblemMetrics({
      ...base,
      claims: [{ kind: "hypothesis" }, { kind: "hypothesis" }, { kind: "empirical" }],
      evidenceCount: 6,
      limitations: [
        { hypothesisId: "h1" },
        { hypothesisId: "h1" }, // same hypothesis → counted once
        { hypothesisId: null }, // problem-level → not a hypothesis-with-limitation
      ],
    });
    expect(m.researchQuality.claimCount).toBe(3);
    expect(m.researchQuality.evidenceDensity).toBe(2); // 6 / 3
    expect(m.researchQuality.hypothesisCount).toBe(2);
    expect(m.researchQuality.hypothesesWithLimitation).toBe(1); // distinct h1
    expect(m.researchQuality.limitationHonesty).toBe(0.5); // 1 / 2
  });

  it("nulls density/honesty for an empty problem and notes reliability is operational", () => {
    const m = computeProblemMetrics(base);
    expect(m.researchQuality.evidenceDensity).toBeNull();
    expect(m.researchQuality.limitationHonesty).toBeNull();
    expect(m.reliability.note).toMatch(/Prometheus/);
  });
});
