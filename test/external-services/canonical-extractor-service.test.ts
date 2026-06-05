import { describe, expect, it } from "vitest";

import {
  buildCanonicalExtractorService,
  type CanonicalExtractorAdapter,
} from "../../src/external-services/canonical-extractor-service.js";
import { createProviderCanonicalExtractorAdapter } from "../../src/external-services/provider-adapters.js";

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

  it("can select a provider adapter while keeping provider calls outside the main backend", async () => {
    const app = await buildCanonicalExtractorService({
      provider: {
        provider: "ollama",
        model: "llama-test",
        fetch: async () =>
          new Response(
            JSON.stringify({
              response: JSON.stringify({
                candidates: [
                  {
                    subject: "Mercury",
                    predicate: "is",
                    object: "planet.",
                    confidence: 0.8,
                    rationale: "Direct classification.",
                    sourceSpan: "Mercury is a planet.",
                  },
                ],
              }),
            }),
          ),
      },
    });

    const res = await app.inject({
      method: "POST",
      url: "/extract",
      payload: { statement: "Mercury is a planet." },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      candidates: [
        {
          subject: "Mercury",
          predicate: "is",
          object: "planet",
          confidence: 0.8,
          rationale: "Direct classification.",
          sourceSpan: "Mercury is a planet.",
        },
      ],
    });
  });

  it("can select a provider adapter from external-service environment", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const app = await buildCanonicalExtractorService({
      env: {
        CANONICAL_EXTRACTOR_PROVIDER: "openai",
        OPENAI_API_KEY: "env-openai-key",
        CANONICAL_EXTRACTOR_MODEL: "gpt-env",
        CANONICAL_EXTRACTOR_BASE_URL: "https://openai-compatible.test/v1",
      },
      fetch: async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify({ output_text: JSON.stringify({ candidates: [] }) }));
      },
    });

    const res = await app.inject({
      method: "POST",
      url: "/extract",
      payload: { statement: "Mercury is a planet." },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ candidates: [] });
    expect(calls).toEqual([
      {
        url: "https://openai-compatible.test/v1/responses",
        body: expect.objectContaining({ model: "gpt-env" }),
      },
    ]);
  });

  it("still accepts an explicit adapter for test fixtures and non-provider deployments", async () => {
    const app = await buildCanonicalExtractorService({
      adapter: createProviderCanonicalExtractorAdapter({
        provider: "ollama",
        fetch: async () => new Response(JSON.stringify({ response: JSON.stringify({ candidates: [] }) })),
      }),
    });

    const res = await app.inject({
      method: "POST",
      url: "/extract",
      payload: { statement: "Mercury is a planet." },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ candidates: [] });
  });
});
