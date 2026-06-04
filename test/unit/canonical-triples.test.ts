import { describe, expect, it } from "vitest";

import { extractCanonicalTripleCandidates } from "../../src/domain/canonical-triples.js";

describe("canonical triple extraction", () => {
  it("extracts copular assertions as advisory candidates", () => {
    const [candidate] = extractCanonicalTripleCandidates("Mercury is a planet.");
    expect(candidate).toMatchObject({
      subject: "Mercury",
      predicate: "is_a",
      object: "planet",
      rationale: "copular type assertion",
    });
    expect(candidate.confidence).toBeGreaterThan(0);
    expect(candidate.confidence).toBeLessThanOrEqual(1);
  });

  it("extracts explicit relation verbs", () => {
    const [candidate] = extractCanonicalTripleCandidates("General relativity explains Mercury perihelion precession.");
    expect(candidate).toMatchObject({
      subject: "General relativity",
      predicate: "explains",
      object: "Mercury perihelion precession",
    });

    const [related] = extractCanonicalTripleCandidates("Evidence supports light deflection.");
    expect(related).toMatchObject({
      subject: "Evidence",
      predicate: "supports",
      object: "light deflection",
    });
  });

  it("returns no candidates for unsupported prose instead of inventing structure", () => {
    expect(extractCanonicalTripleCandidates("A dense paragraph with no clear relation marker")).toEqual([]);
  });
});
