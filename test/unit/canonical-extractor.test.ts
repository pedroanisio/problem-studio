import { describe, expect, it } from "vitest";

import { ExternalReasoningServiceError, extractCanonicalTriples } from "../../src/infrastructure/canonical-extractor.js";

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
            null,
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

  it("treats missing external candidates as an empty candidate set", async () => {
    const fakeFetch = async () =>
      ({
        ok: true,
        json: async () => ({}),
      }) as Response;

    const result = await extractCanonicalTriples(
      "No supported relation marker here.",
      { url: "http://extractor.local" },
      fakeFetch as typeof fetch,
    );

    expect(result).toMatchObject({ extractionMethod: "external_canonical_extractor", candidates: [] });
  });

  it("fails closed with a typed error when the external extractor fails without opt-in fallback", async () => {
    const fakeFetch = async () =>
      ({
        ok: false,
        status: 503,
        text: async () => "offline",
      }) as Response;

    await expect(
      extractCanonicalTriples("Mercury is a planet.", { url: "http://extractor.local" }, fakeFetch as typeof fetch),
    ).rejects.toMatchObject({
      service: "canonical_extractor",
      fallbackUsed: false,
    });
  });

  it("uses an explicitly labeled deterministic fallback when opted in", async () => {
    const fakeFetch = async () =>
      ({
        ok: false,
        status: 503,
        text: async () => "offline",
      }) as Response;

    const result = await extractCanonicalTriples(
      "Mercury is a planet.",
      { url: "http://extractor.local" },
      fakeFetch as typeof fetch,
      { allowDeterministicFallback: true },
    );

    expect(result.extractionMethod).toBe("external_canonical_extractor_fallback_deterministic_pattern_v1");
    expect(result.externalFailure).toMatchObject({
      service: "canonical_extractor",
      fallbackUsed: true,
    });
    expect(result.candidates[0]).toMatchObject({ subject: "Mercury", predicate: "is_a", object: "planet" });
  });

  it("bounds hung external extractor calls with a timeout", async () => {
    const fakeFetch = async (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });

    await expect(
      extractCanonicalTriples("Mercury is a planet.", { url: "http://extractor.local" }, fakeFetch as typeof fetch, {
        timeoutMs: 1,
      }),
    ).rejects.toBeInstanceOf(ExternalReasoningServiceError);
  });

  it("normalizes non-Error transport failures into typed failures", async () => {
    const fakeFetch = async () => {
      throw "network down";
    };

    await expect(
      extractCanonicalTriples("Mercury is a planet.", { url: "http://extractor.local" }, fakeFetch as typeof fetch),
    ).rejects.toMatchObject({
      service: "canonical_extractor",
      message: "network down",
      fallbackUsed: false,
    });
  });
});
