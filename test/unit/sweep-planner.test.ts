// TDD (red) — ADR-0009 (ADR-0007 Phase 3): the enumeration-sweep demotion
// planner. FRAME-VISION `proved_now`: a claim is proved only while its
// justification holds. The planner is a PURE derivation over the claims +
// depends_on DAG: every VRF/DRV claim with a depends_on path to an invalid
// node (quality RFT, or lifecycle refuted/superseded) is demoted to OPN, and
// its causes name the invalid roots — the path is preserved, not just the
// verdict. Only `depends_on` edges carry justification; other relationship
// types never propagate demotion.
import { describe, expect, it } from "vitest";

import { planSweepDemotions } from "../../src/domain/sweep.js";

type Claim = { id: string; qualityStatus: string; lifecycleStatus?: string | null };
const rel = (from: string, to: string, type = "depends_on") => ({ fromClaimId: from, toClaimId: to, type });
const byId = (plan: Array<{ claimId: string }>) => new Map(plan.map((d) => [d.claimId, d]));

describe("planSweepDemotions", () => {
  it("demotes a VRF claim whose direct dependency is refuted (quality RFT)", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "RFT" },
      ] as Claim[],
      relationships: [rel("A", "B")],
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ claimId: "A", from: "VRF", to: "OPN", causes: ["B"] });
  });

  it("propagates transitively along the depends_on chain", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "DRV" },
        { id: "C", qualityStatus: "RFT" },
      ] as Claim[],
      relationships: [rel("A", "B"), rel("B", "C")],
    });
    const m = byId(plan);
    expect(m.size).toBe(2);
    expect(m.get("A")).toMatchObject({ from: "VRF", causes: ["C"] });
    expect(m.get("B")).toMatchObject({ from: "DRV", causes: ["C"] });
  });

  it("a refuted LIFECYCLE (refuted/superseded) invalidates like quality RFT", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "ASR", lifecycleStatus: "superseded" },
      ] as Claim[],
      relationships: [rel("A", "B")],
    });
    expect(byId(plan).get("A")).toMatchObject({ to: "OPN", causes: ["B"] });
  });

  it("only VRF and DRV demote — weaker statuses are already not 'proved'", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "CNJ" },
        { id: "B", qualityStatus: "RFT" },
      ] as Claim[],
      relationships: [rel("A", "B")],
    });
    expect(plan).toHaveLength(0);
  });

  it("an unrefuted dependency (e.g. CNJ) does not demote anyone", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "CNJ" },
      ] as Claim[],
      relationships: [rel("A", "B")],
    });
    expect(plan).toHaveLength(0);
  });

  it("non-depends_on relationship types never propagate", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "RFT" },
      ] as Claim[],
      relationships: [rel("A", "B", "supports"), rel("A", "B", "contradicts")],
    });
    expect(plan).toHaveLength(0);
  });

  it("diamond: only the branch reaching the refuted node demotes", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "VRF" },
        { id: "C", qualityStatus: "VRF" },
        { id: "D", qualityStatus: "RFT" },
      ] as Claim[],
      relationships: [rel("A", "B"), rel("A", "C"), rel("B", "D")],
    });
    const m = byId(plan);
    expect(m.size).toBe(2);
    expect(m.has("A")).toBe(true);
    expect(m.has("B")).toBe(true);
    expect(m.has("C")).toBe(false);
  });

  it("refuted claims themselves are never demoted (RFT is terminal) and multiple causes are collected sorted", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "R2", qualityStatus: "RFT" },
        { id: "R1", qualityStatus: "RFT" },
      ] as Claim[],
      relationships: [rel("A", "R2"), rel("A", "R1")],
    });
    expect(plan).toHaveLength(1);
    expect(plan[0].causes).toEqual(["R1", "R2"]);
  });

  it("returns an empty plan for an empty or healthy graph", () => {
    expect(planSweepDemotions({ claims: [], relationships: [] })).toEqual([]);
    expect(
      planSweepDemotions({
        claims: [{ id: "A", qualityStatus: "VRF" }] as Claim[],
        relationships: [],
      }),
    ).toEqual([]);
  });
});
