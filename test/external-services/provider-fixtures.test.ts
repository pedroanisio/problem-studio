import { describe, expect, it } from "vitest";

import { extractCanonicalTripleCandidates } from "../../src/domain/canonical-triples.js";
import {
  CANONICAL_EXTRACTOR_GOLDEN_FIXTURES,
  evaluateCanonicalExtractorFixtures,
  isCanonicalExtractorProductionReady,
  type FixtureExtractor,
} from "../../src/external-services/provider-fixtures.js";

describe("provider-level extractor fixtures and calibration", () => {
  it("accepts the deterministic extractor against the golden fixture pack", async () => {
    const report = await evaluateCanonicalExtractorFixtures(extractCanonicalTripleCandidates);

    expect(report.passed).toBe(true);
    expect(report.failures).toEqual([]);
    expect(report.summary).toMatchObject({
      total: CANONICAL_EXTRACTOR_GOLDEN_FIXTURES.length,
      passed: CANONICAL_EXTRACTOR_GOLDEN_FIXTURES.length,
    });
  });

  it("rejects hallucinated candidates for unsupported prose", async () => {
    const hallucinating: FixtureExtractor = async (statement) => [
      {
        subject: "Invented entity",
        predicate: "causes",
        object: "unsupported outcome",
        confidence: 0.92,
        rationale: "model guessed",
        sourceSpan: statement,
      },
    ];

    const report = await evaluateCanonicalExtractorFixtures(hallucinating);

    expect(report.passed).toBe(false);
    expect(report.failures).toContainEqual(
      expect.objectContaining({
        fixtureId: "empty-no-explicit-relation",
        reason: "expected_empty_output",
      }),
    );
  });

  it("requires source-span faithfulness and calibrated confidence before production enablement", async () => {
    const unfaithful: FixtureExtractor = async () => [
      {
        subject: "Mercury",
        predicate: "is_a",
        object: "planet",
        confidence: 0.99,
        rationale: "copular type assertion",
        sourceSpan: "not copied from input",
      },
    ];

    const report = await evaluateCanonicalExtractorFixtures(unfaithful);

    expect(report.passed).toBe(false);
    expect(report.failures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "source_span_not_in_statement" }),
        expect.objectContaining({ reason: "confidence_outside_expected_band" }),
      ]),
    );
    expect(isCanonicalExtractorProductionReady(report)).toBe(false);
  });
});
