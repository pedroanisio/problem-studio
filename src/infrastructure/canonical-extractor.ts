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

export interface ExternalReasoningFailure {
  service: "canonical_extractor";
  message: string;
  fallbackUsed: boolean;
}

export interface CanonicalExtractorOptions {
  allowDeterministicFallback?: boolean;
  timeoutMs?: number;
  maxCandidates?: number;
}

export class ExternalReasoningServiceError extends Error {
  readonly service = "canonical_extractor";

  constructor(message: string, readonly fallbackUsed: boolean) {
    super(message);
  }
}

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_CANDIDATES = 50;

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
  options: CanonicalExtractorOptions,
): Promise<CanonicalTripleCandidate[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const res = await doFetch(cfg.url!, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ statement }),
    signal: controller.signal,
  }).finally(() => clearTimeout(timeout));
  if (!res.ok) throw new Error(`canonical extractor failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { candidates?: unknown[] };
  return (body.candidates ?? []).filter(validCandidate).slice(0, options.maxCandidates ?? DEFAULT_MAX_CANDIDATES);
}

export async function extractCanonicalTriples(
  statement: string,
  cfg: CanonicalExtractorConfig = canonicalExtractorConfig(),
  doFetch: FetchLike = fetch,
  options: CanonicalExtractorOptions = {},
): Promise<{ extractionMethod: string; candidates: CanonicalTripleCandidate[]; externalFailure?: ExternalReasoningFailure }> {
  if (isCanonicalExtractorEnabled(cfg)) {
    try {
      return {
        extractionMethod: "external_canonical_extractor",
        candidates: await externalExtract(statement, cfg, doFetch, options),
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (options.allowDeterministicFallback) {
        return {
          extractionMethod: `external_canonical_extractor_fallback_${CANONICAL_TRIPLE_EXTRACTION_METHOD}`,
          candidates: extractCanonicalTripleCandidates(statement).slice(0, options.maxCandidates ?? DEFAULT_MAX_CANDIDATES),
          externalFailure: { service: "canonical_extractor", message, fallbackUsed: true },
        };
      }
      throw new ExternalReasoningServiceError(message, false);
    }
  }
  return {
    extractionMethod: CANONICAL_TRIPLE_EXTRACTION_METHOD,
    candidates: extractCanonicalTripleCandidates(statement).slice(0, options.maxCandidates ?? DEFAULT_MAX_CANDIDATES),
  };
}
