// FRAME Phase 2 canonical-triple extractor integration.
//
// Production deployments may set CANONICAL_EXTRACTOR_URL to an NLP/LLM service.
// The service must return the same candidate shape as the deterministic local
// extractor. Either way, outputs remain advisory until explicitly reviewed.

import {
  extractCanonicalTripleCandidates,
  CANONICAL_TRIPLE_EXTRACTION_METHOD,
  type CanonicalTripleCandidate,
} from "../domain/canonical-triples.js";

export interface CanonicalExtractorConfig {
  url?: string;
}

export function canonicalExtractorConfig(): CanonicalExtractorConfig {
  return { url: process.env.CANONICAL_EXTRACTOR_URL };
}

export function isCanonicalExtractorEnabled(cfg: CanonicalExtractorConfig = canonicalExtractorConfig()): boolean {
  return typeof cfg.url === "string" && cfg.url.length > 0;
}

type FetchLike = typeof fetch;

function validCandidate(x: unknown): x is CanonicalTripleCandidate {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  return (
    typeof r.subject === "string" &&
    r.subject.length > 0 &&
    typeof r.predicate === "string" &&
    r.predicate.length > 0 &&
    (r.object === undefined || typeof r.object === "string") &&
    typeof r.confidence === "number" &&
    r.confidence >= 0 &&
    r.confidence <= 1 &&
    typeof r.rationale === "string" &&
    typeof r.sourceSpan === "string"
  );
}

async function externalExtract(
  statement: string,
  cfg: CanonicalExtractorConfig,
  doFetch: FetchLike,
): Promise<CanonicalTripleCandidate[]> {
  const res = await doFetch(cfg.url!, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ statement }),
  });
  if (!res.ok) throw new Error(`canonical extractor failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { candidates?: unknown[] };
  return (body.candidates ?? []).filter(validCandidate);
}

export async function extractCanonicalTriples(
  statement: string,
  cfg: CanonicalExtractorConfig = canonicalExtractorConfig(),
  doFetch: FetchLike = fetch,
): Promise<{ extractionMethod: string; candidates: CanonicalTripleCandidate[] }> {
  if (isCanonicalExtractorEnabled(cfg)) {
    return { extractionMethod: "external_canonical_extractor", candidates: await externalExtract(statement, cfg, doFetch) };
  }
  return {
    extractionMethod: CANONICAL_TRIPLE_EXTRACTION_METHOD,
    candidates: extractCanonicalTripleCandidates(statement),
  };
}
