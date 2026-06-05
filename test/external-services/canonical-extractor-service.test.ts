import { describe, expect, it } from "vitest";

import {
  buildCanonicalExtractorService,
  type CanonicalExtractorAdapter,
} from "../../src/external-services/canonical-extractor-service.js";

describe("external canonical extractor service", () => {
  it("serves the backend extractor contract over HTTP", async () => {
    const app = await buildCanonicalExtractorService();

    const res = await app.inject({
      method: "POST",
      url: "/extract",
      payload: { statement: "General relativity explains Mercury perihelion precession." },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      candidates: [
        expect.objectContaining({
          subject: "General relativity",
          predicate: "explains",
          object: "Mercury perihelion precession",
          confidence: expect.any(Number),
          rationale: expect.any(String),
          sourceSpan: "General relativity explains Mercury perihelion precession.",
        }),
      ],
    });
  });

  it("validates requests before calling the provider adapter", async () => {
    let calls = 0;
    const adapter: CanonicalExtractorAdapter = async () => {
      calls += 1;
      return [];
    };
    const app = await buildCanonicalExtractorService({ adapter, maxStatementChars: 8 });

    const res = await app.inject({
      method: "POST",
      url: "/extract",
      payload: { statement: "Mercury is a planet." },
    });

    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ error: "statement_too_large" });
    expect(calls).toBe(0);
  });

  it("normalizes and filters provider output to the backend contract", async () => {
    const adapter: CanonicalExtractorAdapter = async () => [
      null,
      {
        subject: " Light ",
        predicate: "HAS",
        object: " constant velocity. ",
        confidence: 1.7,
        rationale: "  direct assertion  ",
        sourceSpan: "Light has constant velocity.",
      },
      { subject: "", predicate: "bad", confidence: 0.5, rationale: "bad", sourceSpan: "bad" },
    ];
    const app = await buildCanonicalExtractorService({ adapter });

    const res = await app.inject({
      method: "POST",
      url: "/",
      payload: { statement: "Light has constant velocity." },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      candidates: [
        {
          subject: "Light",
          predicate: "has",
          object: "constant velocity",
          confidence: 1,
          rationale: "direct assertion",
          sourceSpan: "Light has constant velocity.",
        },
      ],
    });
  });
});
