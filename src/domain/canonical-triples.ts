// FRAME Phase 2 canonical-triple extraction core.
//
// This module is intentionally deterministic. It is the built-in verifier-safe
// extractor used when no LLM/NLP service is configured, and it is also the
// shape contract external extractors must satisfy. It produces candidates, not
// writes: every output is advisory until a reviewer accepts it.

import { canonicalize } from "./dedup.js";

export const CANONICAL_TRIPLE_EXTRACTION_METHOD = "deterministic_pattern_v1" as const;

export interface CanonicalTripleCandidate {
  subject: string;
  predicate: string;
  object?: string;
  confidence: number;
  rationale: string;
  sourceSpan: string;
}

const RELATION_PATTERNS: Array<{
  pattern: RegExp;
  predicate: string | ((match: RegExpMatchArray) => string);
  confidence: number;
  rationale: string;
}> = [
  {
    pattern: /^(.+?)\s+(?:is|are|was|were)\s+(?:a|an|the)\s+(.+)$/iu,
    predicate: "is_a",
    confidence: 0.72,
    rationale: "copular type assertion",
  },
  {
    pattern: /^(.+?)\s+(?:is|are|was|were)\s+(.+)$/iu,
    predicate: "is",
    confidence: 0.68,
    rationale: "copular assertion",
  },
  {
    pattern: /^(.+?)\s+(causes|caused by|supports|refutes|implies|depends on|contradicts|extends|confirms|explains)\s+(.+)$/iu,
    predicate: (m) => canonicalize(m[2]).replace(/\s+/g, "_"),
    confidence: 0.76,
    rationale: "explicit relation verb",
  },
  {
    pattern: /^(.+?)\s+(?:has|have|had)\s+(.+)$/iu,
    predicate: "has",
    confidence: 0.66,
    rationale: "possession/property assertion",
  },
];

function cleanTerm(term: string): string {
  return term
    .replace(/^[\s"'`([{]+/u, "")
    .replace(/[\s"'`)\]}]+$/u, "")
    .replace(/[.!?;:,]+$/u, "")
    .trim();
}

function splitStatements(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

function validCandidate(c: CanonicalTripleCandidate): boolean {
  return c.subject.length > 0 && c.predicate.length > 0 && c.subject !== c.object;
}

export function extractCanonicalTripleCandidates(text: string): CanonicalTripleCandidate[] {
  const statements = splitStatements(text);
  const out: CanonicalTripleCandidate[] = [];

  for (const statement of statements) {
    const normalized = cleanTerm(statement);
    if (!normalized) continue;
    for (const spec of RELATION_PATTERNS) {
      const match = normalized.match(spec.pattern);
      if (!match) continue;
      const subject = cleanTerm(match[1]);
      const object = cleanTerm(match[match.length - 1]);
      const rawPredicate = typeof spec.predicate === "function" ? spec.predicate(match) : spec.predicate;
      const candidate: CanonicalTripleCandidate = {
        subject,
        predicate: canonicalize(rawPredicate).replace(/\s+/g, "_"),
        object: object || undefined,
        confidence: spec.confidence,
        rationale: spec.rationale,
        sourceSpan: statement,
      };
      if (validCandidate(candidate)) out.push(candidate);
      break;
    }
  }

  return out;
}
