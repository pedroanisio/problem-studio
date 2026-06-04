// SPECFORGE:GENERATED — state machine Claim.lifecycleState
import { describe, it, expect } from "vitest";

// Runtime guards: SubmitClaimForVerification, VerifyClaim, ContestClaim, RefuteClaim, SupersedeClaim, RetractClaim enforce fromStates at handler level (L8 transition guard).

// Topology: the spec's allowed transitions (declarative, not runtime).
// These tests verify the graph is correctly transcribed from the spec.
// Runtime enforcement is in the handlers listed above (L8 guard).
const VALID = new Set<string>(["proposed->under_verification","under_verification->verified","verified->contested","supported->contested","contested->refuted","under_verification->refuted","proposed->superseded","under_verification->superseded","supported->superseded","verified->superseded","contested->superseded","proposed->retracted","under_verification->retracted","supported->retracted","verified->retracted","contested->retracted","refuted->retracted"]);
function allowed(from: string, to: string) { return VALID.has(from + "->" + to); }

describe("Claim state machine — topology", () => {
  it("proposed -> under_verification is allowed", () => { expect(allowed("proposed", "under_verification")).toBe(true); });
  it("under_verification -> verified is allowed", () => { expect(allowed("under_verification", "verified")).toBe(true); });
  it("verified -> contested is allowed", () => { expect(allowed("verified", "contested")).toBe(true); });
  it("supported -> contested is allowed", () => { expect(allowed("supported", "contested")).toBe(true); });
  it("contested -> refuted is allowed", () => { expect(allowed("contested", "refuted")).toBe(true); });
  it("under_verification -> refuted is allowed", () => { expect(allowed("under_verification", "refuted")).toBe(true); });
  it("proposed -> superseded is allowed", () => { expect(allowed("proposed", "superseded")).toBe(true); });
  it("under_verification -> superseded is allowed", () => { expect(allowed("under_verification", "superseded")).toBe(true); });
  it("supported -> superseded is allowed", () => { expect(allowed("supported", "superseded")).toBe(true); });
  it("verified -> superseded is allowed", () => { expect(allowed("verified", "superseded")).toBe(true); });
  it("contested -> superseded is allowed", () => { expect(allowed("contested", "superseded")).toBe(true); });
  it("proposed -> retracted is allowed", () => { expect(allowed("proposed", "retracted")).toBe(true); });
  it("under_verification -> retracted is allowed", () => { expect(allowed("under_verification", "retracted")).toBe(true); });
  it("supported -> retracted is allowed", () => { expect(allowed("supported", "retracted")).toBe(true); });
  it("verified -> retracted is allowed", () => { expect(allowed("verified", "retracted")).toBe(true); });
  it("contested -> retracted is allowed", () => { expect(allowed("contested", "retracted")).toBe(true); });
  it("refuted -> retracted is allowed", () => { expect(allowed("refuted", "retracted")).toBe(true); });
  it("proposed -> supported is rejected", () => { expect(allowed("proposed", "supported")).toBe(false); });
  it("proposed -> verified is rejected", () => { expect(allowed("proposed", "verified")).toBe(false); });
  it("proposed -> contested is rejected", () => { expect(allowed("proposed", "contested")).toBe(false); });
  it("proposed -> refuted is rejected", () => { expect(allowed("proposed", "refuted")).toBe(false); });
  it("under_verification -> proposed is rejected", () => { expect(allowed("under_verification", "proposed")).toBe(false); });
});
