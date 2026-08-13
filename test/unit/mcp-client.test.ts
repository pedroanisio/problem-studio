// TDD (red): minimal MCP Streamable-HTTP client used by the doc-ray source
// adapter. doc-ray's only public machine surface is its MCP endpoint
// (https://doc-ray.com/mcp — Bearer-authed, stateless_http), so the resolver
// needs a plain-fetch MCP caller: initialize → tools/call, JSON or SSE
// responses, structuredContent or JSON-in-text results.
import { describe, expect, it } from "vitest";

import { McpToolError, callMcpTool } from "../../src/infrastructure/mcp-client.js";

type Call = { url: string; init: RequestInit };

function fakeFetch(
  responder: (url: string, body: Record<string, unknown>, init: RequestInit) => Response | Promise<Response>,
): { fetch: typeof globalThis.fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    return responder(url, body, init ?? {});
  }) as typeof globalThis.fetch;
  return { fetch: fetchImpl, calls };
}

const json = (payload: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json", ...headers },
  });

const rpcResult = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });

function respondSequence() {
  // Standard happy-path server: initialize, initialized notification, tools/call.
  return (url: string, body: Record<string, unknown>) => {
    if (body["method"] === "initialize") {
      return json(
        rpcResult(body["id"], {
          protocolVersion: "2025-03-26",
          capabilities: {},
          serverInfo: { name: "doc-ray", version: "test" },
        }),
        { "mcp-session-id": "sess-123" },
      );
    }
    if (body["method"] === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }
    if (body["method"] === "tools/call") {
      return json(
        rpcResult(body["id"], {
          content: [{ type: "text", text: JSON.stringify([{ ordinal: 1, text: "hello world" }]) }],
          isError: false,
        }),
      );
    }
    throw new Error(`unexpected method ${String(body["method"])}`);
  };
}

describe("callMcpTool protocol flow", () => {
  it("initializes, notifies, then calls the tool, echoing the session id", async () => {
    const { fetch, calls } = fakeFetch(respondSequence());
    const result = await callMcpTool(
      "http://mcp.example/mcp",
      "read_document_sentences",
      { document_id: "d-1" },
      { fetch: fetch },
    );
    expect(result.rows).toEqual([{ ordinal: 1, text: "hello world" }]);
    const methods = calls.map((c) => (JSON.parse(String(c.init.body)) as { method: string }).method);
    expect(methods).toEqual(["initialize", "notifications/initialized", "tools/call"]);
    // Follow-up requests carry the session id the server minted on initialize.
    const followUpHeaders = calls.slice(1).map((c) => new Headers(c.init.headers).get("mcp-session-id"));
    expect(followUpHeaders).toEqual(["sess-123", "sess-123"]);
    for (const c of calls) {
      expect(new Headers(c.init.headers).get("accept")).toContain("text/event-stream");
    }
  });

  it("sends Authorization: Bearer when a token is provided, on every request", async () => {
    const { fetch, calls } = fakeFetch(respondSequence());
    await callMcpTool("http://mcp.example/mcp", "t", {}, { fetch: fetch, token: "tok-1" });
    for (const c of calls) {
      expect(new Headers(c.init.headers).get("authorization")).toBe("Bearer tok-1");
    }
  });

  it("omits the Authorization header when no token is provided", async () => {
    const { fetch, calls } = fakeFetch(respondSequence());
    await callMcpTool("http://mcp.example/mcp", "t", {}, { fetch: fetch });
    for (const c of calls) {
      expect(new Headers(c.init.headers).get("authorization")).toBeNull();
    }
  });
});

describe("callMcpTool result parsing", () => {
  it("prefers structuredContent when present", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json(
          rpcResult(body["id"], {
            content: [{ type: "text", text: "ignored" }],
            structuredContent: { result: [{ ordinal: 7, text: "structured" }] },
            isError: false,
          }),
        );
      }
      return respondSequence()(url, body);
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual([{ ordinal: 7, text: "structured" }]);
  });

  it("flattens multiple text blocks each carrying one JSON row (FastMCP list returns)", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json(
          rpcResult(body["id"], {
            content: [
              { type: "text", text: JSON.stringify({ ordinal: 1, text: "a" }) },
              { type: "text", text: JSON.stringify({ ordinal: 2, text: "b" }) },
            ],
            isError: false,
          }),
        );
      }
      return respondSequence()(url, body);
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual([
      { ordinal: 1, text: "a" },
      { ordinal: 2, text: "b" },
    ]);
  });

  it("parses SSE (text/event-stream) responses, using the last data event", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        const payload = rpcResult(body["id"], {
          content: [{ type: "text", text: JSON.stringify([{ ordinal: 3, text: "sse row" }]) }],
          isError: false,
        });
        const sse = `event: message\ndata: ${JSON.stringify(payload)}\n\n`;
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      return respondSequence()(url, body);
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual([{ ordinal: 3, text: "sse row" }]);
  });

  it("accepts structuredContent as a bare array", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json(
          rpcResult(body["id"], { content: [], structuredContent: [{ ordinal: 1 }], isError: false }),
        );
      }
      return respondSequence()(url, body);
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual([{ ordinal: 1 }]);
  });

  it("wraps a non-array structuredContent object without a result key as a single row", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json(
          rpcResult(body["id"], { content: [], structuredContent: { some: "object" }, isError: false }),
        );
      }
      return respondSequence()(url, body);
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual([{ some: "object" }]);
  });

  it("skips non-text content blocks and works without a session id header", async () => {
    const { fetch } = fakeFetch((url, body) => {
      // No mcp-session-id header on initialize; result mixes block types.
      if (body["method"] === "initialize") {
        return json(rpcResult(body["id"], { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "s", version: "0" } }));
      }
      if (body["method"] === "notifications/initialized") return new Response(null, { status: 202 });
      return json(
        rpcResult(body["id"], {
          content: [
            { type: "image", data: "…" },
            { type: "text", text: JSON.stringify({ ordinal: 9, text: "kept" }) },
          ],
          isError: false,
        }),
      );
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual([{ ordinal: 9, text: "kept" }]);
  });

  it("keeps non-JSON text blocks as raw text rows", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json(
          rpcResult(body["id"], { content: [{ type: "text", text: "plain prose" }], isError: false }),
        );
      }
      return respondSequence()(url, body);
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual(["plain prose"]);
  });
});

describe("callMcpTool failures", () => {
  it("throws McpToolError kind=http on a non-2xx response (401 names auth in the message)", async () => {
    const { fetch } = fakeFetch(() => new Response('{"error":"authentication required"}', { status: 401 }));
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("http");
    expect((err as McpToolError).message).toMatch(/401/);
  });

  it("throws McpToolError kind=tool when the tool result has isError: true", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json(
          rpcResult(body["id"], {
            content: [{ type: "text", text: "bad_input: document_id must be a UUID" }],
            isError: true,
          }),
        );
      }
      return respondSequence()(url, body);
    });
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("tool");
    expect((err as McpToolError).message).toMatch(/bad_input/);
  });

  it("throws McpToolError kind=rpc on a JSON-RPC error envelope", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json({ jsonrpc: "2.0", id: body["id"], error: { code: -32602, message: "unknown tool" } });
      }
      return respondSequence()(url, body);
    });
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("rpc");
    expect((err as McpToolError).message).toMatch(/unknown tool/);
  });

  it("throws McpToolError kind=network when fetch itself rejects", async () => {
    const failing = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof globalThis.fetch;
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: failing }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("network");
  });

  it("throws McpToolError kind=rpc when initialize itself returns an RPC error", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "initialize") {
        return json({ jsonrpc: "2.0", id: body["id"], error: { code: -32600, message: "bad init" } });
      }
      return respondSequence()(url, body);
    });
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("rpc");
    expect((err as McpToolError).message).toMatch(/bad init/);
  });

  it("throws McpToolError kind=http when tools/call (not initialize) returns non-2xx", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") return new Response("boom", { status: 500 });
      return respondSequence()(url, body);
    });
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("http");
    expect((err as McpToolError).message).toMatch(/500/);
  });

  it("throws McpToolError kind=rpc on an empty or unparseable tools/call body", async () => {
    for (const bodyText of ["", "not json at all"]) {
      const { fetch } = fakeFetch((url, body) => {
        if (body["method"] === "tools/call") {
          return new Response(bodyText, { status: 200, headers: { "content-type": "application/json" } });
        }
        return respondSequence()(url, body);
      });
      const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(McpToolError);
      expect((err as McpToolError).kind).toBe("rpc");
    }
  });

  it("throws kind=rpc when an SSE response carries no data events", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return new Response(": keepalive only\n\n", {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      return respondSequence()(url, body);
    });
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("rpc");
  });

  it("reports 'no detail' when a tool error carries no text content", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "tools/call") {
        return json(rpcResult(body["id"], { content: [{ type: "image", data: "x" }], isError: true }));
      }
      return respondSequence()(url, body);
    });
    const err = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpToolError);
    expect((err as McpToolError).kind).toBe("tool");
    expect((err as McpToolError).message).toMatch(/no detail/);
  });

  it("survives a server that rejects the initialized notification", async () => {
    const { fetch } = fakeFetch((url, body) => {
      if (body["method"] === "notifications/initialized") {
        return new Response("nope", { status: 400 });
      }
      return respondSequence()(url, body);
    });
    const result = await callMcpTool("http://x/mcp", "t", {}, { fetch: fetch });
    expect(result.rows).toEqual([{ ordinal: 1, text: "hello world" }]);
  });
});
