// Minimal MCP Streamable-HTTP caller (plain fetch, no SDK) — the transport
// behind the doc-ray source adapter. doc-ray's managed deployment exposes no
// public GraphQL; its machine surface is a Bearer-authed, stateless MCP
// endpoint. One exported function: initialize → notifications/initialized →
// tools/call, tolerant of JSON or SSE responses and of results shaped as
// structuredContent, a single JSON text block, or one text block per row
// (FastMCP list returns).

export type McpFailureKind = "network" | "http" | "rpc" | "tool";

export class McpToolError extends Error {
  constructor(
    readonly kind: McpFailureKind,
    message: string,
  ) {
    super(message);
  }
}

export interface McpCallOptions {
  token?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export interface McpToolResult {
  /** Parsed rows: JSON payloads from the result (arrays flattened), raw strings for non-JSON text. */
  rows: unknown[];
}

const PROTOCOL_VERSION = "2025-03-26";
const DEFAULT_TIMEOUT_MS = 10_000;

interface RpcEnvelope {
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

/** Extract the JSON-RPC envelope from a plain-JSON or SSE (text/event-stream) response body. */
async function readEnvelope(response: Response): Promise<RpcEnvelope | null> {
  const raw = await response.text().catch(() => "");
  if (raw === "") return null;
  const contentType = response.headers.get("content-type") ?? "";
  let source = raw;
  if (contentType.includes("text/event-stream")) {
    // The response is a finite SSE stream; the envelope is the last data event.
    const dataLines = raw
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) return null;
    source = dataLines[dataLines.length - 1]!;
  }
  try {
    return JSON.parse(source) as RpcEnvelope;
  } catch {
    return null;
  }
}

async function post(
  url: string,
  payload: Record<string, unknown>,
  sessionId: string | undefined,
  options: McpCallOptions,
): Promise<Response> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
  };
  if (options.token) headers["authorization"] = `Bearer ${options.token}`;
  if (sessionId) headers["mcp-session-id"] = sessionId;
  try {
    return await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new McpToolError(
      "network",
      `MCP endpoint ${url} is unreachable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function toolResultRows(result: Record<string, unknown>): unknown[] {
  // Preferred: structured output. FastMCP wraps list returns as { result: [...] }.
  const structured = result["structuredContent"];
  if (structured !== undefined && structured !== null) {
    if (Array.isArray(structured)) return structured;
    const inner = (structured as Record<string, unknown>)["result"];
    if (Array.isArray(inner)) return inner;
    return [structured];
  }
  const content = Array.isArray(result["content"]) ? (result["content"] as unknown[]) : [];
  const rows: unknown[] = [];
  for (const block of content) {
    const b = block as { type?: unknown; text?: unknown };
    if (b.type !== "text" || typeof b.text !== "string") continue;
    try {
      const parsed: unknown = JSON.parse(b.text);
      if (Array.isArray(parsed)) rows.push(...parsed);
      else rows.push(parsed);
    } catch {
      rows.push(b.text);
    }
  }
  return rows;
}

function contentText(result: Record<string, unknown>): string {
  const content = Array.isArray(result["content"]) ? (result["content"] as unknown[]) : [];
  return content
    .map((block) => {
      const b = block as { text?: unknown };
      return typeof b.text === "string" ? b.text : "";
    })
    .filter((t) => t !== "")
    .join("; ");
}

/**
 * Call one MCP tool over Streamable HTTP and return its parsed rows.
 *
 * The full handshake runs on every call (the servers we target are
 * stateless_http, so this is the supported mode); a session id returned by
 * initialize is echoed on the follow-ups for stateful servers. A rejected
 * initialized-notification is tolerated — stateless servers may 4xx it.
 */
export async function callMcpTool(
  url: string,
  tool: string,
  args: Record<string, unknown>,
  options: McpCallOptions = {},
): Promise<McpToolResult> {
  const initResponse = await post(
    url,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "problem-studio-source-resolver", version: "1.0" },
      },
    },
    undefined,
    options,
  );
  if (!initResponse.ok) {
    throw new McpToolError(
      "http",
      `MCP initialize at ${url} returned HTTP ${initResponse.status}${initResponse.status === 401 ? " (authentication required — set the token hook)" : ""}`,
    );
  }
  const sessionId = initResponse.headers.get("mcp-session-id") ?? undefined;
  const initEnvelope = await readEnvelope(initResponse);
  if (initEnvelope?.error) {
    throw new McpToolError("rpc", `MCP initialize failed: ${initEnvelope.error.message ?? "unknown error"}`);
  }

  // Fire-and-forget per spec; stateless servers may reject it — that is fine.
  await post(url, { jsonrpc: "2.0", method: "notifications/initialized" }, sessionId, options)
    .then((r) => r.body?.cancel())
    .catch(() => undefined);

  const callResponse = await post(
    url,
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: tool, arguments: args } },
    sessionId,
    options,
  );
  if (!callResponse.ok) {
    throw new McpToolError(
      "http",
      `MCP tools/call ${tool} at ${url} returned HTTP ${callResponse.status}${callResponse.status === 401 ? " (authentication required — set the token hook)" : ""}`,
    );
  }
  const envelope = await readEnvelope(callResponse);
  if (!envelope) {
    throw new McpToolError("rpc", `MCP tools/call ${tool} returned an unparseable payload`);
  }
  if (envelope.error) {
    throw new McpToolError("rpc", `MCP tools/call ${tool} failed: ${envelope.error.message ?? "unknown error"}`);
  }
  const result = envelope.result ?? {};
  if (result["isError"] === true) {
    throw new McpToolError("tool", `MCP tool ${tool} errored: ${contentText(result) || "no detail"}`);
  }
  return { rows: toolResultRows(result) };
}
