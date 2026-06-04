// Unit tests for the FRAME Phase 1a semantic matcher (pure, no DB, no model).
import { describe, it, expect } from "vitest";
import {
  linkConfidence,
  findSemanticMatch,
  type EquivalencePair,
  type ExistingTriple,
} from "../../src/domain/semantic-dedup.js";

const pair = (a: string, b: string, confidence: number | null = null): EquivalencePair => ({ a, b, confidence });

describe("linkConfidence (transitive equivalence closure)", () => {
  it("identical tokens are linked with confidence 1 (no edge needed)", () => {
    expect(linkConfidence("mercury", "mercury", [])).toBe(1);
  });

  it("unconnected tokens return null", () => {
    expect(linkConfidence("mercury", "venus", [pair("mercury", "innerplanet")])).toBeNull();
  });

  it("a direct edge links with that edge's confidence (null → 1)", () => {
    expect(linkConfidence("mercury", "innerplanet", [pair("mercury", "innerplanet", 0.9)])).toBe(0.9);
    expect(linkConfidence("mercury", "innerplanet", [pair("mercury", "innerplanet")])).toBe(1);
  });

  it("is undirected (order of the asserted pair does not matter)", () => {
    expect(linkConfidence("innerplanet", "mercury", [pair("mercury", "innerplanet", 0.8)])).toBe(0.8);
  });

  it("is transitive; confidence is the path bottleneck (min edge)", () => {
    // mercury ≡ innerplanet (0.9) ≡ rock (0.6) → bottleneck 0.6
    const pairs = [pair("mercury", "innerplanet", 0.9), pair("innerplanet", "rock", 0.6)];
    expect(linkConfidence("mercury", "rock", pairs)).toBe(0.6);
  });

  it("takes the widest path when multiple routes exist", () => {
    // direct weak edge (0.3) vs two-hop strong path (min 0.8) → prefer 0.8
    const pairs = [
      pair("a", "b", 0.3),
      pair("a", "c", 0.9),
      pair("c", "b", 0.8),
    ];
    expect(linkConfidence("a", "b", pairs)).toBe(0.8);
  });

  it("normalizes tokens before comparing (case/whitespace/punctuation)", () => {
    expect(linkConfidence("  Mercury. ", "mercury", [])).toBe(1);
    expect(linkConfidence("Mercury", "Inner Planet", [pair("mercury", "inner planet", 0.7)])).toBe(0.7);
  });
});

describe("findSemanticMatch", () => {
  const rows = (...r: Array<[string, string, string]>): ExistingTriple[] =>
    r.map(([id, subject, predicate]) => ({ id, subject, predicate }));

  it("flags an equivalent entity + equivalent property as a potential duplicate", () => {
    const existing = rows(["claim-1", "light", "velocity"]);
    const entityEq = [pair("light", "speedOfLight", 0.94)];
    const propertyEq = [pair("velocity", "constancy", 0.9)];
    const m = findSemanticMatch({ subject: "speedOfLight", predicate: "constancy" }, existing, entityEq, propertyEq);
    expect(m).not.toBeNull();
    expect(m!.targetId).toBe("claim-1");
    expect(m!.confidence).toBe(0.9); // min(0.94, 0.9)
    expect(m!.viaEntityEquivalence).toBe(true);
    expect(m!.viaPropertyEquivalence).toBe(true);
  });

  it("flags identical subject+predicate even with no equivalences (confidence 1)", () => {
    const existing = rows(["claim-1", "Mercury", "perihelionPrecession"]);
    const m = findSemanticMatch({ subject: "mercury", predicate: "perihelion precession" }, existing, [], []);
    // different surface forms, but distinct from claim-1's tokens → not exact here
    expect(m).toBeNull();
    const m2 = findSemanticMatch({ subject: "Mercury", predicate: "perihelionPrecession" }, existing, [], []);
    expect(m2!.confidence).toBe(1);
    expect(m2!.viaEntityEquivalence).toBe(false);
    expect(m2!.viaPropertyEquivalence).toBe(false);
  });

  it("does NOT match when only the entity is equivalent (property differs)", () => {
    const existing = rows(["claim-1", "mercury", "mass"]);
    const entityEq = [pair("mercury", "innerplanet", 0.9)];
    const m = findSemanticMatch({ subject: "innerplanet", predicate: "perihelionPrecession" }, existing, entityEq, []);
    expect(m).toBeNull();
  });

  it("skips rows missing a triple half and returns the best of several matches", () => {
    const existing: ExistingTriple[] = [
      { id: "no-triple", subject: null, predicate: null },
      { id: "weak", subject: "m2", predicate: "p" },
      { id: "strong", subject: "m1", predicate: "p" },
    ];
    const entityEq = [pair("mercury", "m1", 0.95), pair("mercury", "m2", 0.4)];
    const m = findSemanticMatch({ subject: "mercury", predicate: "p" }, existing, entityEq, []);
    expect(m!.targetId).toBe("strong"); // 0.95 beats 0.4
    expect(m!.confidence).toBe(0.95);
  });

  it("returns null when the candidate triple is empty after normalization", () => {
    const existing = rows(["claim-1", "mercury", "mass"]);
    expect(findSemanticMatch({ subject: "  ", predicate: "mass" }, existing, [], [])).toBeNull();
  });
});
