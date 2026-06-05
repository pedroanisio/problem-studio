import Fastify, { type FastifyInstance } from "fastify";

import { extractCanonicalTripleCandidates, type CanonicalTripleCandidate } from "../domain/canonical-triples.js";
import { canonicalize } from "../domain/dedup.js";
import {
  createProviderCanonicalExtractorAdapter,
  providerCanonicalExtractorConfigFromEnv,
  type ProviderCanonicalExtractorConfig,
} from "./provider-adapters.js";

export type CanonicalExtractorAdapter = (statement: string) => Promise<unknown[]> | unknown[];

export interface CanonicalExtractorServiceOptions {
  adapter?: CanonicalExtractorAdapter;
  provider?: ProviderCanonicalExtractorConfig;
  env?: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
  maxStatementChars?: number;
  maxCandidates?: number;
}

const DEFAULT_MAX_STATEMENT_CHARS = 20_000;
const DEFAULT_MAX_CANDIDATES = 50;

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const out = value.trim();
  return out.length > 0 ? out : undefined;
}

function cleanObject(value: unknown): string | undefined {
  const out = cleanText(value);
  if (!out) return undefined;
  return out.replace(/[.!?;:,]+$/u, "").trim() || undefined;
}

function confidence(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(1, value));
}

function normalizeCandidate(value: unknown): CanonicalTripleCandidate | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const subject = cleanText(raw.subject);
  const rawPredicate = cleanText(raw.predicate);
  const rationale = cleanText(raw.rationale);
  const sourceSpan = cleanText(raw.sourceSpan);
  const candidateConfidence = confidence(raw.confidence);
  if (!subject || !rawPredicate || candidateConfidence === undefined || !rationale || !sourceSpan) return undefined;
  const predicate = canonicalize(rawPredicate).replace(/\s+/g, "_");
  const object = cleanObject(raw.object);
  if (!predicate || subject === object) return undefined;
  return {
    subject,
    predicate,
    object,
    confidence: candidateConfidence,
    rationale,
    sourceSpan,
  };
}

function requestStatement(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  return cleanText((body as Record<string, unknown>).statement);
}

export async function buildCanonicalExtractorService(options: CanonicalExtractorServiceOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const provider = options.provider ?? providerCanonicalExtractorConfigFromEnv(options.env);
  const adapter =
    options.adapter ??
    (provider
      ? createProviderCanonicalExtractorAdapter({ ...provider, fetch: provider.fetch ?? options.fetch })
      : (statement: string) => extractCanonicalTripleCandidates(statement));
  const maxStatementChars = options.maxStatementChars ?? DEFAULT_MAX_STATEMENT_CHARS;
  const maxCandidates = options.maxCandidates ?? DEFAULT_MAX_CANDIDATES;

  async function handleExtract(req: { body: unknown }, reply: { code: (statusCode: number) => typeof reply }) {
    const statement = requestStatement(req.body);
    if (!statement) {
      reply.code(400);
      return { error: "invalid_request", detail: "body.statement must be a non-empty string" };
    }
    if (statement.length > maxStatementChars) {
      reply.code(413);
      return { error: "statement_too_large", detail: `statement exceeds ${maxStatementChars} characters` };
    }

    const rawCandidates = await adapter(statement);
    const candidates = (Array.isArray(rawCandidates) ? rawCandidates : [])
      .map(normalizeCandidate)
      .filter((c): c is CanonicalTripleCandidate => c !== undefined)
      .slice(0, maxCandidates);
    return { candidates };
  }

  app.post("/", handleExtract);
  app.post("/extract", handleExtract);
  app.get("/healthz", async () => ({ ok: true }));

  return app;
}
