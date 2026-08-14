// src/infrastructure — FRAME Phase 4 (Scale) bibliographic source fetchers.
//
// Thin HTTP clients for arXiv (Atom feed) and PubMed (esummary JSON). Endpoints
// default to the public APIs and are overridable via ARXIV_API_URL /
// PUBMED_API_URL; `fetch` is injectable so the parsers and the import endpoint
// can be tested without network. PALS's LAW: the returned payload is untrusted
// raw text — it is validated by the pure parsers (src/domain/bibliographic-import)
// before anything is persisted.

import { ExternalServiceError } from "../generated/errors.js";

export interface BibFetchConfig {
  arxivUrl: string;
  pubmedUrl: string;
}

export function bibFetchConfig(): BibFetchConfig {
  return {
    arxivUrl: process.env.ARXIV_API_URL || "http://export.arxiv.org/api/query",
    pubmedUrl: process.env.PUBMED_API_URL || "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi",
  };
}

type FetchLike = typeof fetch;

/** Fetch an arXiv Atom feed for a search query. Returns the raw XML. */
export async function fetchArxiv(
  query: string,
  maxResults: number,
  cfg: BibFetchConfig = bibFetchConfig(),
  doFetch: FetchLike = fetch,
): Promise<string> {
  const n = Math.min(Math.max(Math.trunc(maxResults) || 10, 1), 100);
  const url = `${cfg.arxivUrl}?search_query=${encodeURIComponent(query)}&max_results=${n}`;
  const res = await doFetch(url, { method: "GET", headers: { accept: "application/atom+xml" } });
  if (!res.ok) throw new ExternalServiceError("arxiv", "fetch failed", res.status);
  return res.text();
}

/** Fetch a PubMed esummary (JSON) for a set of PMIDs. Returns the raw JSON text. */
export async function fetchPubmed(
  ids: string[],
  cfg: BibFetchConfig = bibFetchConfig(),
  doFetch: FetchLike = fetch,
): Promise<string> {
  const idList = ids.map((s) => String(s).trim()).filter(Boolean).slice(0, 200).join(",");
  const url = `${cfg.pubmedUrl}?db=pubmed&retmode=json&id=${encodeURIComponent(idList)}`;
  const res = await doFetch(url, { method: "GET", headers: { accept: "application/json" } });
  if (!res.ok) throw new ExternalServiceError("pubmed", "fetch failed", res.status);
  return res.text();
}
