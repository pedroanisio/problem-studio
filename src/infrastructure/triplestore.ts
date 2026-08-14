// src/infrastructure — Apache Jena Fuseki triple-store client (FRAME Phase 1).
//
// The SQL store remains the source of truth; this client mirrors a problem's
// RDF projection (see src/application/rdf/export.ts) into a tenant-scoped
// Fuseki named graph so it can be queried with SPARQL 1.1. Transitive equivalence closure
// (owl:sameAs*) is expressed with SPARQL property paths, so no OWL reasoner is
// required — Fuseki with a plain dataset is sufficient.
//
// CONFIG-GATED: everything keys off FUSEKI_URL. When it is unset (e.g. the unit
// test harness, or a deployment that has not provisioned the triple store) the
// client reports `enabled = false` and callers degrade gracefully (503) instead
// of failing — the SQL store and the read-only Turtle export still work.
//
// ARCHITECTURAL CONTRACT (PALS's LAW): this transports already-serialized,
// deterministic RDF. It performs no inference of its own; any SPARQL result is
// a function of the loaded triples + the query.

import { ExternalServiceError } from "../generated/errors.js";

/** Effective config, read lazily so tests can set/unset env per case. */
export interface TripleStoreConfig {
  url?: string;
  dataset: string;
  user: string;
  password: string;
}

export function tripleStoreConfig(): TripleStoreConfig {
  return {
    url: process.env.FUSEKI_URL,
    dataset: process.env.FUSEKI_DATASET || "frame",
    user: process.env.FUSEKI_USER || "admin",
    password: process.env.FUSEKI_PASSWORD || "",
  };
}

export function isEnabled(cfg: TripleStoreConfig = tripleStoreConfig()): boolean {
  return typeof cfg.url === "string" && cfg.url.length > 0;
}

/** Tenant-scoped named-graph IRI for a problem RDF mirror. */
export const problemGraphIri = (tenantId: string, problemId: string): string =>
  `https://frame.local/tenant/${encodeURIComponent(tenantId)}/problem/${encodeURIComponent(problemId)}`;

type FetchLike = typeof fetch;

function authHeader(cfg: TripleStoreConfig): Record<string, string> {
  if (!cfg.password) return {};
  const token = Buffer.from(`${cfg.user}:${cfg.password}`).toString("base64");
  return { authorization: `Basic ${token}` };
}

function base(cfg: TripleStoreConfig): string {
  return `${cfg.url!.replace(/\/$/, "")}/${cfg.dataset}`;
}

export class TripleStoreDisabledError extends Error {
  constructor() {
    super("triple store is not configured (FUSEKI_URL unset)");
    this.name = "TripleStoreDisabledError";
  }
}

/**
 * Replace a problem's named graph with `turtle` via the SPARQL Graph Store
 * Protocol (PUT = replace, so the mirror is idempotent). Throws
 * TripleStoreDisabledError when the store is not configured.
 */
export async function loadProblemGraph(
  tenantId: string,
  problemId: string,
  turtle: string,
  cfg: TripleStoreConfig = tripleStoreConfig(),
  doFetch: FetchLike = fetch,
): Promise<void> {
  if (!isEnabled(cfg)) throw new TripleStoreDisabledError();
  const url = `${base(cfg)}/data?graph=${encodeURIComponent(problemGraphIri(tenantId, problemId))}`;
  const res = await doFetch(url, {
    method: "PUT",
    headers: { "content-type": "text/turtle; charset=utf-8", ...authHeader(cfg) },
    body: turtle,
  });
  if (!res.ok) {
    throw new ExternalServiceError("fuseki", "graph load failed", res.status, await safeText(res));
  }
}

export interface GraphDeletionSummary {
  configured: boolean;
  skipped: boolean;
  attempted: number;
  deleted: number;
  failed: number;
  problemGraphCount: number;
}

/**
 * Delete a problem's named graph through the SPARQL Graph Store Protocol.
 * Throws TripleStoreDisabledError when the store is not configured.
 */
export async function deleteProblemGraph(
  tenantId: string,
  problemId: string,
  cfg: TripleStoreConfig = tripleStoreConfig(),
  doFetch: FetchLike = fetch,
): Promise<void> {
  if (!isEnabled(cfg)) throw new TripleStoreDisabledError();
  const url = `${base(cfg)}/data?graph=${encodeURIComponent(problemGraphIri(tenantId, problemId))}`;
  const res = await doFetch(url, {
    method: "DELETE",
    headers: authHeader(cfg),
  });
  if (!res.ok) {
    throw new ExternalServiceError("fuseki", "graph delete failed", res.status, await safeText(res));
  }
}

/**
 * Delete all known problem graphs for a tenant and return certificate evidence.
 * Disabled Fuseki is an explicit skipped state, not an implicit success.
 */
export async function deleteProblemGraphs(
  tenantId: string,
  problemIds: string[],
  cfg: TripleStoreConfig = tripleStoreConfig(),
  doFetch: FetchLike = fetch,
): Promise<GraphDeletionSummary> {
  if (!isEnabled(cfg)) {
    return {
      configured: false,
      skipped: true,
      attempted: 0,
      deleted: 0,
      failed: 0,
      problemGraphCount: problemIds.length,
    };
  }

  let deleted = 0;
  for (const problemId of problemIds) {
    await deleteProblemGraph(tenantId, problemId, cfg, doFetch);
    deleted += 1;
  }

  return {
    configured: true,
    skipped: false,
    attempted: problemIds.length,
    deleted,
    failed: 0,
    problemGraphCount: problemIds.length,
  };
}

export interface SparqlResults {
  head: { vars: string[] };
  results: { bindings: Array<Record<string, { type: string; value: string }>> };
}

/** Curated tenant/problem-scoped claim projection query. */
export function problemClaimsQuery(tenantId: string, problemId: string): string {
  return `PREFIX ap: <https://example.org/academic-paper/>
SELECT ?claim ?statement ?kind ?lifecycleStatus ?about ?measuredProperty WHERE {
  GRAPH <${problemGraphIri(tenantId, problemId)}> {
    ?claim a ap:Claim ;
      ap:statement ?statement ;
      ap:kind ?kind ;
      ap:lifecycleStatus ?lifecycleStatus .
    OPTIONAL { ?claim ap:about ?about . }
    OPTIONAL { ?claim ap:measuredProperty ?measuredProperty . }
  }
}
ORDER BY ?claim`;
}

/**
 * Run the curated claim projection for a single tenant/problem graph. Callers
 * must not pass tenant-supplied SPARQL through this path.
 */
export async function queryProblemClaims(
  tenantId: string,
  problemId: string,
  cfg: TripleStoreConfig = tripleStoreConfig(),
  doFetch: FetchLike = fetch,
): Promise<SparqlResults> {
  return sparqlQuery(problemClaimsQuery(tenantId, problemId), cfg, doFetch);
}

/**
 * Run a SPARQL 1.1 SELECT/ASK query against the dataset, returning the standard
 * SPARQL-results JSON. Throws TripleStoreDisabledError when not configured.
 */
export async function sparqlQuery(
  query: string,
  cfg: TripleStoreConfig = tripleStoreConfig(),
  doFetch: FetchLike = fetch,
): Promise<SparqlResults> {
  if (!isEnabled(cfg)) throw new TripleStoreDisabledError();
  const res = await doFetch(`${base(cfg)}/query`, {
    method: "POST",
    headers: {
      "content-type": "application/sparql-query",
      accept: "application/sparql-results+json",
      ...authHeader(cfg),
    },
    body: query,
  });
  if (!res.ok) throw new ExternalServiceError("fuseki", "query failed", res.status, await safeText(res));
  return (await res.json()) as SparqlResults;
}

async function safeText(res: { text: () => Promise<string> }): Promise<string> {
  try {
    return (await res.text()).slice(0, 500);
  } catch {
    return "";
  }
}
