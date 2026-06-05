import type { CanonicalTripleCandidate } from "../domain/canonical-triples.js";

export type FixtureExtractor = (statement: string) => Promise<CanonicalTripleCandidate[]> | CanonicalTripleCandidate[];

export interface ExpectedCandidate {
  subject: string;
  predicate: string;
  object?: string;
  confidenceMin: number;
  confidenceMax: number;
}

export interface CanonicalExtractorFixture {
  id: string;
  statement: string;
  expectedCandidates: ExpectedCandidate[];
}

export interface FixtureFailure {
  fixtureId: string;
  reason:
    | "expected_empty_output"
    | "missing_expected_candidate"
    | "invalid_candidate_contract"
    | "source_span_not_in_statement"
    | "confidence_outside_expected_band";
  detail: string;
}

export interface FixtureReport {
  passed: boolean;
  summary: {
    total: number;
    passed: number;
    failed: number;
  };
  failures: FixtureFailure[];
}

export const CANONICAL_EXTRACTOR_GOLDEN_FIXTURES: CanonicalExtractorFixture[] = [
  {
    id: "copular-type-mercury",
    statement: "Mercury is a planet.",
    expectedCandidates: [{ subject: "Mercury", predicate: "is_a", object: "planet", confidenceMin: 0.65, confidenceMax: 0.8 }],
  },
  {
    id: "explicit-relation-explains",
    statement: "General relativity explains Mercury perihelion precession.",
    expectedCandidates: [
      {
        subject: "General relativity",
        predicate: "explains",
        object: "Mercury perihelion precession",
        confidenceMin: 0.7,
        confidenceMax: 0.85,
      },
    ],
  },
  {
    id: "property-light",
    statement: "Light has constant velocity.",
    expectedCandidates: [{ subject: "Light", predicate: "has", object: "constant velocity", confidenceMin: 0.6, confidenceMax: 0.75 }],
  },
  {
    id: "empty-no-explicit-relation",
    statement: "Mercury perihelion precession, Einstein, 1915.",
    expectedCandidates: [],
  },
];

function validCandidate(candidate: CanonicalTripleCandidate): boolean {
  return (
    typeof candidate.subject === "string" &&
    candidate.subject.length > 0 &&
    typeof candidate.predicate === "string" &&
    candidate.predicate.length > 0 &&
    (candidate.object === undefined || typeof candidate.object === "string") &&
    typeof candidate.confidence === "number" &&
    Number.isFinite(candidate.confidence) &&
    candidate.confidence >= 0 &&
    candidate.confidence <= 1 &&
    typeof candidate.rationale === "string" &&
    candidate.rationale.length > 0 &&
    typeof candidate.sourceSpan === "string" &&
    candidate.sourceSpan.length > 0
  );
}

function sameCandidate(candidate: CanonicalTripleCandidate, expected: ExpectedCandidate): boolean {
  return candidate.subject === expected.subject && candidate.predicate === expected.predicate && candidate.object === expected.object;
}

function candidateDetail(candidate: CanonicalTripleCandidate): string {
  return `${candidate.subject} ${candidate.predicate} ${candidate.object ?? ""}`.trim();
}

export async function evaluateCanonicalExtractorFixtures(extractor: FixtureExtractor): Promise<FixtureReport> {
  const failures: FixtureFailure[] = [];
  let passedFixtures = 0;

  for (const fixture of CANONICAL_EXTRACTOR_GOLDEN_FIXTURES) {
    const candidates = await extractor(fixture.statement);
    const fixtureFailureStart = failures.length;

    for (const candidate of candidates) {
      if (!validCandidate(candidate)) {
        failures.push({
          fixtureId: fixture.id,
          reason: "invalid_candidate_contract",
          detail: candidateDetail(candidate),
        });
        continue;
      }
      if (!fixture.statement.includes(candidate.sourceSpan)) {
        failures.push({
          fixtureId: fixture.id,
          reason: "source_span_not_in_statement",
          detail: candidate.sourceSpan,
        });
      }
    }

    if (fixture.expectedCandidates.length === 0) {
      if (candidates.length > 0) {
        failures.push({
          fixtureId: fixture.id,
          reason: "expected_empty_output",
          detail: `got ${candidates.length} candidate(s)`,
        });
      }
    } else {
      for (const expected of fixture.expectedCandidates) {
        const match = candidates.find((candidate) => sameCandidate(candidate, expected));
        if (!match) {
          failures.push({
            fixtureId: fixture.id,
            reason: "missing_expected_candidate",
            detail: `${expected.subject} ${expected.predicate} ${expected.object ?? ""}`.trim(),
          });
          continue;
        }
        if (match.confidence < expected.confidenceMin || match.confidence > expected.confidenceMax) {
          failures.push({
            fixtureId: fixture.id,
            reason: "confidence_outside_expected_band",
            detail: `${match.confidence} not in [${expected.confidenceMin}, ${expected.confidenceMax}]`,
          });
        }
      }
    }

    if (failures.length === fixtureFailureStart) passedFixtures += 1;
  }

  return {
    passed: failures.length === 0,
    summary: {
      total: CANONICAL_EXTRACTOR_GOLDEN_FIXTURES.length,
      passed: passedFixtures,
      failed: CANONICAL_EXTRACTOR_GOLDEN_FIXTURES.length - passedFixtures,
    },
    failures,
  };
}

export function isCanonicalExtractorProductionReady(report: FixtureReport): boolean {
  return report.passed;
}
