import { describe, expect, it } from "vitest";

import {
  createProviderCanonicalExtractorAdapter,
  providerCanonicalExtractorConfigFromEnv,
} from "../../src/external-services/provider-adapters.js";

const candidate = {
  subject: "General relativity",
  predicate: "explains",
  object: "Mercury perihelion precession",
  confidence: 0.92,
  rationale: "The statement directly links the theory to the observation.",
  sourceSpan: "General relativity explains Mercury perihelion precession.",
};

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

describe("provider canonical extractor adapters", () => {
  it("calls OpenAI through the Responses API without adding an SDK dependency", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetch: typeof globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse({ output_text: JSON.stringify({ candidates: [candidate] }) });
    };
    const adapter = createProviderCanonicalExtractorAdapter({
      provider: "openai",
      apiKey: "test-openai-key",
      model: "gpt-test",
      fetch,
    });

    await expect(adapter("General relativity explains Mercury perihelion precession.")).resolves.toEqual([candidate]);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.openai.com/v1/responses");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.headers).toMatchObject({
      authorization: "Bearer test-openai-key",
      "content-type": "application/json",
    });
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      model: "gpt-test",
      text: { format: expect.objectContaining({ type: "json_schema" }) },
    });
  });

  it("calls Anthropic through Messages API headers and parses content text", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetch: typeof globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse({
        content: [{ type: "text", text: JSON.stringify({ candidates: [candidate] }) }],
      });
    };
    const adapter = createProviderCanonicalExtractorAdapter({
      provider: "anthropic",
      apiKey: "test-anthropic-key",
      model: "claude-test",
      fetch,
    });

    await expect(adapter("General relativity explains Mercury perihelion precession.")).resolves.toEqual([candidate]);

    expect(calls[0]?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(calls[0]?.init?.headers).toMatchObject({
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      "x-api-key": "test-anthropic-key",
    });
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      max_tokens: 1200,
      model: "claude-test",
      messages: [{ role: "user", content: expect.any(String) }],
    });
  });

  it("calls Ollama through local generate API and requests non-streamed JSON", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetch: typeof globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse({ response: JSON.stringify({ candidates: [candidate] }) });
    };
    const adapter = createProviderCanonicalExtractorAdapter({
      provider: "ollama",
      baseUrl: "http://ollama.test",
      model: "llama-test",
      fetch,
    });

    await expect(adapter("General relativity explains Mercury perihelion precession.")).resolves.toEqual([candidate]);

    expect(calls[0]?.url).toBe("http://ollama.test/api/generate");
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      format: "json",
      model: "llama-test",
      stream: false,
    });
  });

  it("extracts provider configuration from external-service environment variables only", () => {
    expect(
      providerCanonicalExtractorConfigFromEnv({
        CANONICAL_EXTRACTOR_PROVIDER: "openai",
        OPENAI_API_KEY: "openai-key",
      }),
    ).toEqual({
      provider: "openai",
      apiKey: "openai-key",
      model: undefined,
      baseUrl: undefined,
    });
    expect(
      providerCanonicalExtractorConfigFromEnv({
        CANONICAL_EXTRACTOR_PROVIDER: "anthropic",
        ANTHROPIC_API_KEY: "key",
        CANONICAL_EXTRACTOR_MODEL: "claude-test",
        CANONICAL_EXTRACTOR_BASE_URL: "https://example.test",
      }),
    ).toEqual({
      provider: "anthropic",
      apiKey: "key",
      model: "claude-test",
      baseUrl: "https://example.test",
    });
    expect(
      providerCanonicalExtractorConfigFromEnv({
        CANONICAL_EXTRACTOR_PROVIDER: "ollama",
        OLLAMA_API_KEY: "ollama-key",
      }),
    ).toMatchObject({ provider: "ollama", apiKey: "ollama-key" });
    expect(providerCanonicalExtractorConfigFromEnv({ CANONICAL_EXTRACTOR_PROVIDER: "bad" })).toBeUndefined();
  });

  it("parses supported provider response envelopes", async () => {
    const envelopes = [
      { output: [{ content: [{ text: JSON.stringify({ candidates: [candidate] }) }] }] },
      { choices: [{ message: { content: "```json\n" + JSON.stringify({ candidates: [candidate] }) + "\n```" } }] },
      { content: [{ type: "metadata" }, { text: "prefix " + JSON.stringify({ candidates: [candidate] }) + " suffix" }] },
    ];

    for (const body of envelopes) {
      const adapter = createProviderCanonicalExtractorAdapter({
        provider: "openai",
        fetch: async () => jsonResponse(body),
      });
      await expect(adapter("General relativity explains Mercury perihelion precession.")).resolves.toEqual([candidate]);
    }
  });

  it("fails closed on invalid JSON or provider HTTP failure", async () => {
    const invalidJson = createProviderCanonicalExtractorAdapter({
      provider: "ollama",
      fetch: async () => jsonResponse({ response: "not json" }),
    });
    await expect(invalidJson("Mercury is a planet.")).rejects.toThrow("did not return valid canonical extractor JSON");

    const httpFailure = createProviderCanonicalExtractorAdapter({
      provider: "openai",
      apiKey: "key",
      fetch: async () => jsonResponse({ error: "nope" }, { status: 503 }),
    });
    await expect(httpFailure("Mercury is a planet.")).rejects.toThrow("provider openai failed: 503");

    const missingText = createProviderCanonicalExtractorAdapter({
      provider: "anthropic",
      fetch: async () => jsonResponse({ content: [{ type: "tool_use" }] }),
    });
    await expect(missingText("Mercury is a planet.")).rejects.toThrow("did not return canonical extractor text");

    const missingCandidates = createProviderCanonicalExtractorAdapter({
      provider: "openai",
      fetch: async () => jsonResponse({ output_text: "{}" }),
    });
    await expect(missingCandidates("Mercury is a planet.")).rejects.toThrow("did not return a candidates array");
  });
});
