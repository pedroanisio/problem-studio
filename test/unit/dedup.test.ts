// Unit tests for the FRAME Phase 0 deduplication core (src/domain/dedup.ts).
// These verify the deterministic normalization contract the dedup gate relies
// on: whitespace/case/punctuation variants collapse to one key; meaning-bearing
// differences do not.
import { describe, it, expect } from "vitest";
import {
  CANONICALIZATION_METHOD,
  canonicalize,
  computeDedupKey,
  semanticHash,
} from "../../src/domain/dedup.js";

describe("canonicalize", () => {
  it("lowercases, trims, and collapses internal whitespace", () => {
    expect(canonicalize("  Hello   World  ")).toBe("hello world");
    expect(canonicalize("Hello\tWorld\n")).toBe("hello world");
  });

  it("strips trailing sentence terminators", () => {
    expect(canonicalize("Mercury precesses.")).toBe("mercury precesses");
    expect(canonicalize("Is it true?!")).toBe("is it true");
  });

  it("applies Unicode NFKC folding", () => {
    // U+FB01 (ﬁ ligature) folds to "fi" under NFKC.
    expect(canonicalize("ﬁle")).toBe("file");
  });

  it("is idempotent — canonicalize(canonicalize(x)) === canonicalize(x)", () => {
    const samples = ["  A  B. ", "Hello World!!!", "x\t\ty\n"];
    for (const s of samples) {
      expect(canonicalize(canonicalize(s))).toBe(canonicalize(s));
    }
  });

  it("preserves meaning-bearing differences (no stemming / synonym folding)", () => {
    expect(canonicalize("the cat sat")).not.toBe(canonicalize("the cats sat"));
    expect(canonicalize("light is fast")).not.toBe(canonicalize("light is slow"));
  });
});

describe("semanticHash", () => {
  it("is a 64-char hex SHA-256 and is deterministic", () => {
    const h = semanticHash("mercury precesses");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(semanticHash("mercury precesses")).toBe(h);
  });

  it("differs for different canonical forms", () => {
    expect(semanticHash("a")).not.toBe(semanticHash("b"));
  });
});

describe("computeDedupKey", () => {
  it("collapses whitespace/case/punctuation variants to the same hash", () => {
    const a = computeDedupKey("Mercury's perihelion advances 43 arc-seconds per century.");
    const b = computeDedupKey("  mercury's   perihelion advances 43 arc-seconds per century  ");
    expect(a.canonicalHashValue).toBe(b.canonicalHashValue);
    expect(a.canonicalForm).toBe("mercury's perihelion advances 43 arc-seconds per century");
  });

  it("yields different hashes for distinct statements", () => {
    const a = computeDedupKey("light is constant");
    const b = computeDedupKey("light is variable");
    expect(a.canonicalHashValue).not.toBe(b.canonicalHashValue);
  });

  it("exposes a stable method identifier for the audit trail", () => {
    expect(CANONICALIZATION_METHOD).toBe("hash_v1");
  });
});
