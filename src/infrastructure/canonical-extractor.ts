// FRAME Phase 2 canonical-triple extractor integration.
//
// Production deployments may set CANONICAL_EXTRACTOR_URL to an NLP/LLM service.
// The service must return the same candidate shape as the deterministic local
// extractor. Either way, outputs remain advisory until explicitly reviewed.

import { ExternalInputRejectedError, ExternalServiceError } from "../generated/errors.js";
import {
  extractCanonicalTripleCandidates,
  CANONICAL_TRIPLE_EXTRACTION_METHOD,
  type CanonicalTripleCandidate,
} from "../domain/canonical-triples.js";
import {
  circuitBreakerAllowsRequest,
  recordCircuitBreakerFailure,
  recordCircuitBreakerSuccess,
  resetCircuitBreakerRegistry,
  type CircuitBreakerOptions,
  type CircuitBreakerRegistry,
} from "./external-circuit-breaker.js";
import {
  recordExternalReasoningFilteredOutputs,
  recordExternalReasoningOutput,
  recordExternalReasoningRequest,
} from "./reasoning-observability.js";

export interface CanonicalExtractorConfig {
  url?: string;
  headers?: Record<string, string>;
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
  maxStatementChars?: number;
  circuitBreaker?: CircuitBreakerOptions;
}

export class ExternalReasoningServiceError extends Error {
  readonly service = "canonical_extractor";

  constructor(message: string, readonly fallbackUsed: boolean) {
    super(message);
  }
}

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_CANDIDATES = 50;
const DEFAULT_MAX_STATEMENT_CHARS = 20_000;
const canonicalExtractorCircuitBreakers: CircuitBreakerRegistry = new Map();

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
  const maxStatementChars = options.maxStatementChars ?? DEFAULT_MAX_STATEMENT_CHARS;
  if (statement.length > maxStatementChars) {
    recordExternalReasoningRequest("canonical_extractor", "input_rejected");
    throw new ExternalInputRejectedError(
      "canonical_extractor",
      "/statement",
      "max-statement-chars",
      `at most ${maxStatementChars} characters`,
      `statement exceeds the canonical extractor limit of ${maxStatementChars} characters`,
    );
  }
  if (!circuitBreakerAllowsRequest(canonicalExtractorCircuitBreakers, cfg.url!, options.circuitBreaker)) {
    recordExternalReasoningRequest("canonical_extractor", "circuit_open");
    throw new ExternalServiceError("canonical_extractor", "circuit open");
  }
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await doFetch(cfg.url!, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", ...(cfg.headers ?? {}) },
      body: JSON.stringify({ statement }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));
    if (!res.ok) throw new ExternalServiceError("canonical_extractor", "request failed", res.status, await res.text());
    const body = (await res.json()) as { candidates?: unknown[] };
    const rawCandidates = Array.isArray(body.candidates) ? body.candidates : [];
    const validCandidates = rawCandidates.filter(validCandidate);
    const out = validCandidates.slice(0, options.maxCandidates ?? DEFAULT_MAX_CANDIDATES);
    recordCircuitBreakerSuccess(canonicalExtractorCircuitBreakers, cfg.url!);
    recordExternalReasoningRequest("canonical_extractor", "success", Date.now() - startedAt);
    recordExternalReasoningOutput("canonical_extractor", "candidate", out.length);
    recordExternalReasoningFilteredOutputs("canonical_extractor", rawCandidates.length - validCandidates.length);
    return out;
  } catch (e) {
    recordCircuitBreakerFailure(canonicalExtractorCircuitBreakers, cfg.url!, options.circuitBreaker);
    recordExternalReasoningRequest("canonical_extractor", "failure", Date.now() - startedAt);
    throw e;
  }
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
      if (e instanceof ExternalInputRejectedError) throw e;
      throw new ExternalReasoningServiceError(message, false);
    }
  }
  return {
    extractionMethod: CANONICAL_TRIPLE_EXTRACTION_METHOD,
    candidates: extractCanonicalTripleCandidates(statement).slice(0, options.maxCandidates ?? DEFAULT_MAX_CANDIDATES),
  };
}

export function resetCanonicalExtractorCircuitBreakerForTests(): void {
  resetCircuitBreakerRegistry(canonicalExtractorCircuitBreakers);
}
