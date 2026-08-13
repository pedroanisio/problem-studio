// Unit contract for the source-resolver adapters (ADR-0005). Each adapter
// fetches the cited span from its system through a plain URL hook — doc-ray
// via GraphQL (document.sentences fromOrdinal..toOrdinal), scrapper via
// GET /api/text-content?content_id=… — and returns the span text plus its
// sha256 digest. Errors are typed and name their cause; nothing is retried
// or fabricated.
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";

import {
  fetchSourceSpan,
  quotationBodyMatchesSpan,
  SourceResolverError,
} from "../../src/infrastructure/source-resolver.js";

const okJson = (payload: unknown) =>
  new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });

describe("doc-ray adapter", () => {
  const locator = { system: "doc-ray", documentId: "d0c-1", ordinalStart: 41, ordinalEnd: 42 } as const;

  it("POSTs a GraphQL query with the ordinal slice and joins the sentence texts", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    const result = await fetchSourceSpan(locator, {
      docRayUrl: "http://doc-ray.local",
      fetch: async (url: any, init?: any) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return okJson({
          data: {
            document: {
              sentences: [
                { ordinal: 41, text: "First half.", charStart: 0, charEnd: 11 },
                { ordinal: 42, text: "Second half.", charStart: 12, charEnd: 24 },
              ],
            },
          },
        });
      },
    });
    expect(calls[0].url).toBe("http://doc-ray.local/graphql");
    expect(calls[0].body.variables).toMatchObject({ id: "d0c-1", fromOrdinal: 41, toOrdinal: 42 });
    expect(result.text).toBe("First half. Second half.");
    expect(result.digest).toBe(createHash("sha256").update("First half. Second half.").digest("hex"));
    expect(result.system).toBe("doc-ray");
  });

  it("null document → typed not-found error", async () => {
    await expect(
      fetchSourceSpan(locator, {
        docRayUrl: "http://doc-ray.local",
        fetch: async () => okJson({ data: { document: null } }),
      }),
    ).rejects.toThrowError(SourceResolverError);
    await expect(
      fetchSourceSpan(locator, {
        docRayUrl: "http://doc-ray.local",
        fetch: async () => okJson({ data: { document: null } }),
      }),
    ).rejects.toMatchObject({ reason: "not-found" });
  });

  it("empty sentence slice → not-found (a locator must cite something)", async () => {
    await expect(
      fetchSourceSpan(locator, {
        docRayUrl: "http://doc-ray.local",
        fetch: async () => okJson({ data: { document: { sentences: [] } } }),
      }),
    ).rejects.toMatchObject({ reason: "not-found" });
  });

  it("HTTP error and non-GraphQL payloads → bad-response", async () => {
    await expect(
      fetchSourceSpan(locator, {
        docRayUrl: "http://doc-ray.local",
        fetch: async () => new Response("boom", { status: 500 }),
      }),
    ).rejects.toMatchObject({ reason: "bad-response" });
    await expect(
      fetchSourceSpan(locator, {
        docRayUrl: "http://doc-ray.local",
        fetch: async () => new Response("not json", { status: 200 }),
      }),
    ).rejects.toMatchObject({ reason: "bad-response" });
    await expect(
      fetchSourceSpan(locator, {
        docRayUrl: "http://doc-ray.local",
        fetch: async () => okJson({ errors: [{ message: "bad query" }] }),
      }),
    ).rejects.toMatchObject({ reason: "bad-response" });
  });

  it("missing DOC_RAY_URL → unconfigured error naming the hook", async () => {
    await expect(fetchSourceSpan(locator, { fetch: async () => okJson({}) })).rejects.toMatchObject({
      reason: "unconfigured",
    });
    await expect(fetchSourceSpan(locator, { fetch: async () => okJson({}) })).rejects.toThrowError(/DOC_RAY_URL/);
  });
});

describe("scrapper adapter", () => {
  const locator = { system: "scrapper", captureId: "cap-77" } as const;

  it("GETs /api/text-content with the capture id", async () => {
    const urls: string[] = [];
    const result = await fetchSourceSpan(locator, {
      scrapperUrl: "http://scrapper.local",
      fetch: async (url: any) => {
        urls.push(String(url));
        return okJson({ url: "https://example.org", text_content: "captured text", format: "text" });
      },
    });
    expect(urls[0]).toContain("http://scrapper.local/api/text-content");
    expect(urls[0]).toContain("content_id=cap-77");
    expect(result.text).toBe("captured text");
    expect(result.system).toBe("scrapper");
  });

  it("HTTP 404 → not-found; missing text_content → bad-response", async () => {
    await expect(
      fetchSourceSpan(locator, {
        scrapperUrl: "http://scrapper.local",
        fetch: async () => new Response("nope", { status: 404 }),
      }),
    ).rejects.toMatchObject({ reason: "not-found" });
    await expect(
      fetchSourceSpan(locator, {
        scrapperUrl: "http://scrapper.local",
        fetch: async () => okJson({ url: "https://example.org" }),
      }),
    ).rejects.toMatchObject({ reason: "bad-response" });
  });

  it("network failure → unreachable error", async () => {
    await expect(
      fetchSourceSpan(locator, {
        scrapperUrl: "http://scrapper.local",
        fetch: async () => {
          throw new Error("ECONNREFUSED");
        },
      }),
    ).rejects.toMatchObject({ reason: "unreachable" });
  });

  it("HTTP 500 → bad-response (distinct from not-found)", async () => {
    await expect(
      fetchSourceSpan(locator, {
        scrapperUrl: "http://scrapper.local",
        fetch: async () => new Response("boom", { status: 500 }),
      }),
    ).rejects.toMatchObject({ reason: "bad-response" });
  });
});

describe("quotationBodyMatchesSpan", () => {
  it("matches when the body occurs in the span, whitespace-insensitively", () => {
    expect(quotationBodyMatchesSpan("b   c\nd", "a b c d e")).toBe(true);
    expect(quotationBodyMatchesSpan("a b c d e", "a b c d e")).toBe(true);
  });
  it("is case-sensitive and rejects absent text", () => {
    expect(quotationBodyMatchesSpan("A B", "a b c")).toBe(false);
    expect(quotationBodyMatchesSpan("missing words", "a b c")).toBe(false);
  });
});
