// src/domain extension zone — FRAME Phase 0 deduplication (hash-only).
//
// This module is the deterministic core of the deduplication pipeline described
// in docs/product/product-definition-frame.md §2.1 and the roadmap's Phase 0 item
// ("Claim filing with basic dedup (hash-only)"). It contains ZERO model calls:
// canonicalization is pure string normalization and the hash is a SHA-256 of the
// canonical form. Given the same input it always produces the same output, which
// is exactly what a dedup key requires and what makes it unit-testable.
//
// SCOPE BOUNDARY (PALS's LAW — no unverifiable surface):
//   • Phase 0 (here): normalize statement text → SHA-256 → exact-match within a
//     problem. Catches verbatim and whitespace/case/punctuation-variant restates.
//   • Phase 1+ (NOT here): canonical TRIPLE extraction (subject-predicate-object)
//     and OWL/SHACL semantic equivalence. Those require an NLP/LLM step whose
//     output is untrusted and MUST be verified before it can gate a write. They
//     are deliberately absent so this module never claims a capability it lacks.
//
// A note on what "hash-only" can and cannot do: it will NOT detect that
// "light speed is constant" and "the velocity of light is invariant" are the
// same claim — that is semantic equivalence (Phase 1+). It WILL collapse
// "Mercury's perihelion advances 43 arc-seconds per century." and
// "  mercury's   perihelion advances 43 arc-seconds per century  " to one key.

import { createHash } from "node:crypto";

/** Identifies the normalization algorithm so stored hashes remain interpretable
 *  if the canonicalization rules ever change (write it into the audit trail). */
export const CANONICALIZATION_METHOD = "hash_v1" as const;

/**
 * Normalize a free-text statement into its Phase-0 canonical form.
 *
 * Steps (each deterministic and order-stable):
 *   1. Unicode NFKC — fold compatibility variants (e.g. ﬁ → fi, full-width forms).
 *   2. Lowercase — case-insensitive matching.
 *   3. Collapse every run of Unicode whitespace to a single ASCII space.
 *   4. Trim leading/trailing space.
 *   5. Strip a single run of trailing sentence terminators (. ! ?) — a claim and
 *      the same claim with a period are not distinct assertions.
 *
 * Intentionally NOT done: stemming, stop-word removal, synonym folding, or any
 * lexical rewrite. Those change meaning-bearing tokens and belong to the
 * semantic (Phase 1+) layer, not to a reversible normalization.
 */
export function canonicalize(statement: string): string {
  return statement
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[.!?]+$/u, "")
    .trim();
}

/** SHA-256 (hex) of a canonical form. The dedup key compared within a problem. */
export function semanticHash(canonicalForm: string): string {
  return createHash("sha256").update(canonicalForm, "utf8").digest("hex");
}

export interface DedupKey {
  canonicalForm: string;
  canonicalHashValue: string;
}

/** Canonicalize then hash — the pair persisted on the row and used for matching. */
export function computeDedupKey(statement: string): DedupKey {
  const canonicalForm = canonicalize(statement);
  return { canonicalForm, canonicalHashValue: semanticHash(canonicalForm) };
}
