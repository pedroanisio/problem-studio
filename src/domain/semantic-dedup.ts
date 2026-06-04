// src/domain extension zone — FRAME Phase 1a semantic near-duplicate detection.
//
// This module is the deterministic core of the SEMANTIC dedup tier (the step up
// from Phase 0's hash-only matching in src/domain/dedup.ts). It decides whether
// a candidate assertion is a near-duplicate of an existing one by comparing
// their canonical triples (subject·predicate) under a CURATED equivalence
// relation — agent-asserted `entity_equivalences` / `property_equivalences`
// rows, treated as undirected and transitive (owl:sameAs* / equivalentProperty*).
//
// SCOPE BOUNDARY (PALS's LAW — no unverifiable surface):
//   • The equivalence relation is curated (provenance-backed rows), so a match
//     is a DETERMINISTIC fact over given data — this module performs ZERO model
//     calls and is fully unit-testable. Given the same inputs it always returns
//     the same verdict.
//   • A match is therefore only ever a *signal* (the caller raises a
//     human-review flag and ACCEPTS the row). It is NEVER a hard rejection, and
//     no unverified/inferred input is allowed to gate a write.
//   • LLM/NLP-assisted triple extraction is explicitly NOT here: it is a later,
//     separately-gated step whose output would be advisory only.
//
// Two assertions are flagged as a potential duplicate when they are about an
// equivalent ENTITY (subject) AND assert an equivalent PROPERTY (predicate).
// The object/value is deliberately NOT required to match: equal subject+predicate
// with a differing value is exactly the "competing claim" case that warrants
// human review rather than a silent merge (product-definition §2.1).

import { canonicalize } from "./dedup.js";

/** A curated equivalence assertion (entity↔entity or property↔property). */
export interface EquivalencePair {
  a: string;
  b: string;
  /** numeric(3,2) in [0,1], or null when the asserter gave no confidence. */
  confidence: number | null;
}

/** An existing persisted triple to compare the candidate against. */
export interface ExistingTriple {
  id: string;
  subject: string | null;
  predicate: string | null;
}

export interface CandidateTriple {
  subject: string;
  predicate: string;
}

export interface SemanticMatch {
  /** id of the existing row the candidate is a potential duplicate of. */
  targetId: string;
  /** min(entity-link confidence, property-link confidence) in [0,1]. */
  confidence: number;
  /** true when subject (resp. predicate) matched only via an equivalence edge. */
  viaEntityEquivalence: boolean;
  viaPropertyEquivalence: boolean;
}

/** A missing confidence on a curated edge is treated as fully confident (1.0):
 *  the asserter declared the equivalence; they merely omitted a score. */
const edgeWeight = (c: number | null): number => (c == null ? 1 : c);

/**
 * Widest-path connectivity between two normalized tokens over the undirected
 * equivalence graph. Returns the bottleneck confidence (the minimum edge weight
 * along the best path, i.e. the path that maximizes that minimum), or null when
 * the tokens are not connected. Identical tokens return 1.0 (an exact match
 * needs no equivalence edge).
 *
 * Pure and total: a small modified-Dijkstra over an in-memory adjacency map.
 */
export function linkConfidence(xRaw: string, yRaw: string, pairs: EquivalencePair[]): number | null {
  // Canonicalize the endpoints so this is correct for any caller (idempotent
  // for findSemanticMatch, which already passes canonical tokens).
  const x = canonicalize(xRaw);
  const y = canonicalize(yRaw);
  if (x === y) return 1;

  const adj = new Map<string, Array<[string, number]>>();
  const link = (u: string, v: string, w: number) => {
    const list = adj.get(u);
    if (list) list.push([v, w]);
    else adj.set(u, [[v, w]]);
  };
  for (const p of pairs) {
    const a = canonicalize(p.a);
    const b = canonicalize(p.b);
    if (a === b) continue; // a degenerate self-pair contributes nothing
    const w = edgeWeight(p.confidence);
    link(a, b, w);
    link(b, a, w);
  }
  if (!adj.has(x) || !adj.has(y)) return null;

  // best[n] = widest (max bottleneck) confidence known from x to n.
  const best = new Map<string, number>([[x, Number.POSITIVE_INFINITY]]);
  const settled = new Set<string>();
  for (;;) {
    let u: string | null = null;
    let ubest = Number.NEGATIVE_INFINITY;
    for (const [n, b] of best) {
      if (!settled.has(n) && b > ubest) {
        ubest = b;
        u = n;
      }
    }
    if (u === null) break;
    if (u === y) return ubest === Number.POSITIVE_INFINITY ? 1 : ubest; // unreachable Inf guard
    settled.add(u);
    for (const [v, w] of adj.get(u) ?? []) {
      if (settled.has(v)) continue;
      const through = Math.min(ubest, w);
      if (through > (best.get(v) ?? Number.NEGATIVE_INFINITY)) best.set(v, through);
    }
  }
  return null;
}

/**
 * Find the best semantic near-duplicate of `candidate` among `existing`, given
 * the curated entity/property equivalences. Returns the highest-confidence
 * match, or null when none qualifies. Rows missing a subject or predicate are
 * skipped (a triple-less row cannot semantically match).
 *
 * "Best" = highest combined confidence (ties broken by first-seen, which the
 * caller orders deterministically), where combined = min(entityConf, propConf).
 */
export function findSemanticMatch(
  candidate: CandidateTriple,
  existing: ExistingTriple[],
  entityPairs: EquivalencePair[],
  propertyPairs: EquivalencePair[],
): SemanticMatch | null {
  const cs = canonicalize(candidate.subject);
  const cp = canonicalize(candidate.predicate);
  if (cs === "" || cp === "") return null; // an empty triple half cannot match

  let bestMatch: SemanticMatch | null = null;
  for (const row of existing) {
    if (!row.subject || !row.predicate) continue;
    const rs = canonicalize(row.subject);
    const rp = canonicalize(row.predicate);

    const eConf = linkConfidence(cs, rs, entityPairs);
    if (eConf == null) continue;
    const pConf = linkConfidence(cp, rp, propertyPairs);
    if (pConf == null) continue;

    const confidence = Math.min(eConf, pConf);
    if (!bestMatch || confidence > bestMatch.confidence) {
      bestMatch = {
        targetId: row.id,
        confidence,
        viaEntityEquivalence: cs !== rs,
        viaPropertyEquivalence: cp !== rp,
      };
    }
  }
  return bestMatch;
}
