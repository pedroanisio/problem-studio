import { describe, expect, it } from "vitest";

import { extractCanonicalTriples } from "../../src/infrastructure/canonical-extractor.js";

describe("canonical extractor integration", () => {
  it("uses the deterministic fallback when no external extractor is configured", async () => {
    const result = await extractCanonicalTriples("Mercury is a planet.", { url: undefined });
    expect(result.extractionMethod).toBe("deterministic_pattern_v1");
    expect(result.candidates[0]).toMatchObject({ subject: "Mercury", predicate: "is_a", object: "planet" });
  });

  it("filters external extractor output through the candidate contract", async () => {
    const calls: unknown[] = [];
    const fakeFetch = async (_url: string | URL | Request, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              subject: "Light",
              predicate: "has",
              object: "constant velocity",
              confidence: 0.91,
              rationale: "model extracted subject-predicate-object",
              sourceSpan: "Light has constant velocity.",
            },
            { subject: "", predicate: "bad", confidence: 4 },
          ],
        }),
      } as Response;
    };

    const result = await extractCanonicalTriples(
      "Light has constant velocity.",
      { url: "http://extractor.local" },
      fakeFetch as typeof fetch,
    );

    expect(calls).toEqual([{ statement: "Light has constant velocity." }]);
    expect(result.extractionMethod).toBe("external_canonical_extractor");
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].confidence).toBe(0.91);
  });
});
