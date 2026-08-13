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
    const err = await fetchSourceSpan(locator, {
      docRayUrl: "http://doc-ray.local",
      fetch: async () => okJson({ data: { document: null } }),
    }).catch((e) => e);
    expect(err).toBeInstanceOf(SourceResolverError);
    expect(err.reason).toBe("not-found");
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
    const err = await fetchSourceSpan(locator, { fetch: async () => okJson({}) }).catch((e) => e);
    expect(err).toMatchObject({ reason: "unconfigured" });
    expect(String(err.message)).toContain("DOC_RAY_URL");
  });
});

// doc-ray's managed deployment exposes no public GraphQL — its machine surface
// is the Bearer-authed MCP endpoint (https://doc-ray.com/mcp). When the MCP
// hook is configured it takes precedence and the adapter reads the same
// ordinal slice via the read_document_sentences tool. Everything downstream
// (ref format, digest, gate-record wording) is transport-invariant.
describe("doc-ray adapter over MCP", () => {
  const locator = {
    system: "doc-ray",
    documentId: "6b1f8f2e-9f1d-4c5a-8f27-3f3a2b1c0d9e",
    ordinalStart: 41,
    ordinalEnd: 42,
  } as const;

  const mcpResponder =
    (rows: unknown[]) =>
    async (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const body = JSON.parse(String(init?.body)) as { method: string; id?: unknown; params?: any };
      if (body.method === "initialize") {
        return okJson({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "doc-ray", version: "t" } } });
      }
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      return okJson({
        jsonrpc: "2.0",
        id: body.id,
        result: { content: [{ type: "text", text: JSON.stringify(rows) }], isError: false },
      });
    };

  it("calls read_document_sentences with the ordinal slice and joins texts in ordinal order", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    const rows = [
      { ordinal: 42, text: "Second half.", charStart: 12, charEnd: 24 },
      { ordinal: 41, text: "First half.", charStart: 0, charEnd: 11 },
    ];
    const responder = mcpResponder(rows);
    const result = await fetchSourceSpan(locator, {
      docRayMcpUrl: "http://mcp.local/mcp",
      fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return responder(url, init);
      }) as typeof globalThis.fetch,
    });
    const toolCall = calls.find((c) => c.body.method === "tools/call");
    expect(toolCall).toBeDefined();
    expect(toolCall!.url).toBe("http://mcp.local/mcp");
    expect(toolCall!.body.params.name).toBe("read_document_sentences");
    expect(toolCall!.body.params.arguments).toMatchObject({
      document_id: locator.documentId,
      from_ordinal: 41,
      to_ordinal: 42,
    });
    // Rows join in ordinal order even if the server returned them unsorted.
    expect(result.text).toBe("First half. Second half.");
    expect(result.digest).toBe(createHash("sha256").update("First half. Second half.").digest("hex"));
    expect(result.ref).toBe(`doc-ray:${locator.documentId}#41-42`);
  });

  it("sends the Bearer token from the token option", async () => {
    const auth: Array<string | null> = [];
    const responder = mcpResponder([{ ordinal: 41, text: "x" }]);
    await fetchSourceSpan(locator, {
      docRayMcpUrl: "http://mcp.local/mcp",
      docRayMcpToken: "sekrit",
      fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
        auth.push(new Headers(init?.headers).get("authorization"));
        return responder(url, init);
      }) as typeof globalThis.fetch,
    });
    expect(auth.length).toBeGreaterThan(0);
    for (const a of auth) expect(a).toBe("Bearer sekrit");
  });

  it("MCP takes precedence over GraphQL when both hooks are set", async () => {
    const urls: string[] = [];
    const responder = mcpResponder([{ ordinal: 41, text: "via mcp" }]);
    const result = await fetchSourceSpan(locator, {
      docRayUrl: "http://graphql.local",
      docRayMcpUrl: "http://mcp.local/mcp",
      fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
        urls.push(String(url));
        return responder(url, init);
      }) as typeof globalThis.fetch,
    });
    expect(result.text).toBe("via mcp");
    expect(urls.every((u) => u.startsWith("http://mcp.local"))).toBe(true);
  });

  it("empty rows → not-found (unknown document and empty slice look identical over MCP)", async () => {
    await expect(
      fetchSourceSpan(locator, { docRayMcpUrl: "http://mcp.local/mcp", fetch: mcpResponder([]) as any }),
    ).rejects.toMatchObject({ reason: "not-found" });
  });

  it("tool error (isError) → bad-response carrying the tool message", async () => {
    const err = await fetchSourceSpan(locator, {
      docRayMcpUrl: "http://mcp.local/mcp",
      fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { method: string; id?: unknown };
        if (body.method === "tools/call") {
          return okJson({
            jsonrpc: "2.0",
            id: body.id,
            result: { content: [{ type: "text", text: "bad_input: nope" }], isError: true },
          });
        }
        return mcpResponder([])(url, init);
      }) as typeof globalThis.fetch,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(SourceResolverError);
    expect(err.reason).toBe("bad-response");
    expect(String(err.message)).toContain("bad_input");
  });

  it("HTTP 401 from the MCP endpoint → bad-response naming authentication", async () => {
    const err = await fetchSourceSpan(locator, {
      docRayMcpUrl: "http://mcp.local/mcp",
      fetch: (async () => new Response('{"error":"authentication required"}', { status: 401 })) as any,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(SourceResolverError);
    expect(err.reason).toBe("bad-response");
    expect(String(err.message)).toMatch(/401/);
  });

  it("connection refusal → unreachable", async () => {
    await expect(
      fetchSourceSpan(locator, {
        docRayMcpUrl: "http://mcp.local/mcp",
        fetch: (async () => {
          throw new Error("ECONNREFUSED");
        }) as any,
      }),
    ).rejects.toMatchObject({ reason: "unreachable" });
  });

  it("env hooks: DOC_RAY_MCP_URL/DOC_RAY_MCP_TOKEN are read when options are absent", async () => {
    process.env["DOC_RAY_MCP_URL"] = "http://env-mcp.local/mcp";
    process.env["DOC_RAY_MCP_TOKEN"] = "env-tok";
    try {
      const seen: Array<{ url: string; auth: string | null }> = [];
      const responder = mcpResponder([{ ordinal: 41, text: "from env" }]);
      const result = await fetchSourceSpan(locator, {
        fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
          seen.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
          return responder(url, init);
        }) as typeof globalThis.fetch,
      });
      expect(result.text).toBe("from env");
      expect(seen[0]!.url).toBe("http://env-mcp.local/mcp");
      expect(seen[0]!.auth).toBe("Bearer env-tok");
    } finally {
      delete process.env["DOC_RAY_MCP_URL"];
      delete process.env["DOC_RAY_MCP_TOKEN"];
    }
  });

  it("unconfigured error names BOTH hooks when neither is set", async () => {
    const err = await fetchSourceSpan(locator, { fetch: (async () => okJson({})) as any }).catch((e) => e);
    expect(err).toMatchObject({ reason: "unconfigured" });
    expect(String(err.message)).toContain("DOC_RAY_URL");
    expect(String(err.message)).toContain("DOC_RAY_MCP_URL");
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
