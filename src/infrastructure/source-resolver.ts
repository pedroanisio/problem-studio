// ADR-0005 — resolvable evidence: fetch the span a Quotation.sourceLocator
// cites from its source system, so the quote can be mechanically checked
// against the stored source (the Verification Law applied to citations).
//
// Integration is URL-hook only — plain fetch against services the operator
// runs; no vendor SDK, mirroring the canonical-extractor pattern. doc-ray has
// two transports because it has two real deployments: self-hosted stacks
// expose GraphQL (DOC_RAY_URL), while the managed deployment's only machine
// surface is its Bearer-authed MCP endpoint (DOC_RAY_MCP_URL +
// DOC_RAY_MCP_TOKEN, e.g. https://doc-ray.com/mcp). The MCP hook takes
// precedence when both are set. Errors are typed and name their cause; an
// unreachable source is an error, never a silent non-match.

import { createHash } from "node:crypto";

import type { SourceLocator } from "../domain/source-locator.js";
import { callMcpTool, McpToolError } from "./mcp-client.js";

export type { SourceLocator };

export interface SourceResolution {
  system: "doc-ray" | "scrapper";
  /** Human-readable pointer used in gate-record queries (e.g. "doc-ray:d0c-1#41-42"). */
  ref: string;
  /** The fetched span, verbatim as the source system returned it. */
  text: string;
  /** sha256 hex of the verbatim span — the integrity anchor stored on the quotation. */
  digest: string;
}

export type SourceResolverFailure = "unconfigured" | "unreachable" | "not-found" | "bad-response";

export class SourceResolverError extends Error {
  constructor(
    readonly system: "doc-ray" | "scrapper",
    readonly reason: SourceResolverFailure,
    message: string,
  ) {
    super(message);
  }
}

export interface SourceResolverOptions {
  fetch?: typeof globalThis.fetch;
  docRayUrl?: string;
  /** MCP endpoint hook (managed doc-ray); takes precedence over the GraphQL hook. */
  docRayMcpUrl?: string;
  docRayMcpToken?: string;
  scrapperUrl?: string;
  /** Extra headers for scrapper requests (tenant-configured auth). */
  scrapperHeaders?: Record<string, string>;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** Resolve one adapter's endpoint config, throwing `unconfigured` when its URL hook is unset. */
function endpoint(
  system: "doc-ray" | "scrapper",
  override: string | undefined,
  envVar: "DOC_RAY_URL" | "SCRAPPER_URL",
  options: SourceResolverOptions,
): { base: string; fetchImpl: typeof globalThis.fetch; timeoutMs: number } {
  const base = override ?? process.env[envVar];
  if (!base) {
    throw new SourceResolverError(system, "unconfigured", `${system} is not configured: set ${envVar}`);
  }
  return {
    base: base.replace(/\/$/, ""),
    fetchImpl: options.fetch ?? globalThis.fetch,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

/** Whitespace-insensitive (but case-sensitive) containment: does the span contain the quoted body? */
export function quotationBodyMatchesSpan(body: string, span: string): boolean {
  const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
  return norm(span).includes(norm(body));
}

const DOC_RAY_QUERY = `query CitedSpan($id: ID!, $fromOrdinal: Int!, $toOrdinal: Int!, $limit: Int!) {
  document(id: $id) {
    sentences(fromOrdinal: $fromOrdinal, toOrdinal: $toOrdinal, limit: $limit) {
      ordinal
      text
      charStart
      charEnd
    }
  }
}`;

async function request(
  system: "doc-ray" | "scrapper",
  fetchImpl: typeof globalThis.fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  try {
    return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new SourceResolverError(
      system,
      "unreachable",
      `${system} at ${url} is unreachable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Shared assembly: order rows, join texts, ref + digest — transport-invariant. */
function docRayResolution(
  locator: Extract<SourceLocator, { system: "doc-ray" }>,
  sentences: Array<{ ordinal?: unknown; text?: unknown }>,
): SourceResolution {
  if (sentences.length === 0) {
    throw new SourceResolverError(
      "doc-ray",
      "not-found",
      `doc-ray document ${locator.documentId} has no sentences in ordinals ${locator.ordinalStart}–${locator.ordinalEnd}`,
    );
  }
  const text = [...sentences]
    .sort((a, b) => Number(a.ordinal ?? 0) - Number(b.ordinal ?? 0))
    .map((s) => String(s.text ?? ""))
    .join(" ");
  return {
    system: "doc-ray",
    ref: `doc-ray:${locator.documentId}#${locator.ordinalStart}-${locator.ordinalEnd}`,
    text,
    digest: sha256(text),
  };
}

/** MCP transport: the managed deployment's read_document_sentences tool over Streamable HTTP. */
async function fetchDocRaySpanViaMcp(
  locator: Extract<SourceLocator, { system: "doc-ray" }>,
  mcpUrl: string,
  options: SourceResolverOptions,
): Promise<SourceResolution> {
  const token = options.docRayMcpToken ?? process.env["DOC_RAY_MCP_TOKEN"];
  let rows: unknown[];
  try {
    const result = await callMcpTool(
      mcpUrl,
      "read_document_sentences",
      {
        document_id: locator.documentId,
        from_ordinal: locator.ordinalStart,
        to_ordinal: locator.ordinalEnd,
        limit: Math.max(1, locator.ordinalEnd - locator.ordinalStart + 1),
        response_format: "concise",
      },
      {
        ...(token !== undefined ? { token } : {}),
        ...(options.fetch !== undefined ? { fetch: options.fetch } : {}),
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      },
    );
    rows = result.rows;
  } catch (error) {
    if (error instanceof McpToolError) {
      throw new SourceResolverError(
        "doc-ray",
        error.kind === "network" ? "unreachable" : "bad-response",
        error.message,
      );
    }
    throw error;
  }
  const sentences = rows.filter(
    (row): row is { ordinal?: unknown; text?: unknown } => typeof row === "object" && row !== null,
  );
  return docRayResolution(locator, sentences);
}

async function fetchDocRaySpan(
  locator: Extract<SourceLocator, { system: "doc-ray" }>,
  options: SourceResolverOptions,
): Promise<SourceResolution> {
  const mcpUrl = options.docRayMcpUrl ?? process.env["DOC_RAY_MCP_URL"];
  if (mcpUrl) return fetchDocRaySpanViaMcp(locator, mcpUrl.replace(/\/$/, ""), options);
  if (!(options.docRayUrl ?? process.env["DOC_RAY_URL"])) {
    throw new SourceResolverError(
      "doc-ray",
      "unconfigured",
      "doc-ray is not configured: set DOC_RAY_MCP_URL (+ DOC_RAY_MCP_TOKEN) for the managed MCP surface, or DOC_RAY_URL for a self-hosted GraphQL API",
    );
  }
  const { base, fetchImpl, timeoutMs } = endpoint("doc-ray", options.docRayUrl, "DOC_RAY_URL", options);
  const limit = Math.max(1, locator.ordinalEnd - locator.ordinalStart + 1);
  const response = await request(
    "doc-ray",
    fetchImpl,
    `${base}/graphql`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query: DOC_RAY_QUERY,
        variables: { id: locator.documentId, fromOrdinal: locator.ordinalStart, toOrdinal: locator.ordinalEnd, limit },
      }),
    },
    timeoutMs,
  );
  if (!response.ok) {
    throw new SourceResolverError("doc-ray", "bad-response", `doc-ray /graphql returned HTTP ${response.status}`);
  }
  const payload = (await response.json().catch(() => null)) as {
    data?: { document?: { sentences?: Array<{ text?: unknown }> } | null };
  } | null;
  if (!payload || payload.data === undefined) {
    throw new SourceResolverError("doc-ray", "bad-response", "doc-ray returned a non-GraphQL payload");
  }
  const document = payload.data.document;
  if (!document) {
    throw new SourceResolverError("doc-ray", "not-found", `doc-ray has no document ${locator.documentId}`);
  }
  const sentences = Array.isArray(document.sentences) ? document.sentences : [];
  return docRayResolution(locator, sentences as Array<{ ordinal?: unknown; text?: unknown }>);
}

async function fetchScrapperSpan(
  locator: Extract<SourceLocator, { system: "scrapper" }>,
  options: SourceResolverOptions,
): Promise<SourceResolution> {
  const { base, fetchImpl, timeoutMs } = endpoint("scrapper", options.scrapperUrl, "SCRAPPER_URL", options);
  const url = `${base}/api/text-content?content_id=${encodeURIComponent(locator.captureId)}&format=text`;
  const response = await request("scrapper", fetchImpl, url, { method: "GET", headers: options.scrapperHeaders ?? {} }, timeoutMs);
  if (response.status === 404) {
    throw new SourceResolverError("scrapper", "not-found", `scrapper has no capture ${locator.captureId}`);
  }
  if (!response.ok) {
    throw new SourceResolverError("scrapper", "bad-response", `scrapper /api/text-content returned HTTP ${response.status}`);
  }
  const payload = (await response.json().catch(() => null)) as { text_content?: unknown } | null;
  if (!payload || typeof payload.text_content !== "string") {
    throw new SourceResolverError("scrapper", "bad-response", "scrapper response carries no text_content");
  }
  return {
    system: "scrapper",
    ref: `scrapper:${locator.captureId}`,
    text: payload.text_content,
    digest: sha256(payload.text_content),
  };
}

/** Fetch the cited span for a locator from its source system. */
export async function fetchSourceSpan(
  locator: SourceLocator,
  options: SourceResolverOptions = {},
): Promise<SourceResolution> {
  return locator.system === "doc-ray" ? fetchDocRaySpan(locator, options) : fetchScrapperSpan(locator, options);
}
