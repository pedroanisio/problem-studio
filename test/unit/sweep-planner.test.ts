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

describe("planSweepDemotions — opt-in weakest-link cap (ADR-0010)", () => {
  const claims = (rows: Array<[string, string]>) =>
    rows.map(([id, q]) => ({ id, qualityStatus: q })) as Array<{ id: string; qualityStatus: string }>;

  it("OFF by default: VRF atop CNJ survives (ADR-0009 refuted-roots-only)", () => {
    const plan = planSweepDemotions({
      claims: claims([["A", "VRF"], ["B", "CNJ"]]),
      relationships: [rel("A", "B")],
    });
    expect(plan).toHaveLength(0);
  });

  it("ON: a VRF claim may not exceed a non-VRF dependency — demoted with the weak dep as cause", () => {
    const plan = planSweepDemotions(
      { claims: claims([["A", "VRF"], ["B", "CNJ"]]), relationships: [rel("A", "B")] },
      { weakestLink: true },
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ claimId: "A", from: "VRF", to: "OPN", causes: ["B"] });
  });

  it("ON: VRF atop DRV is also too strong; DRV atop DRV is fine", () => {
    const strong = planSweepDemotions(
      { claims: claims([["A", "VRF"], ["B", "DRV"]]), relationships: [rel("A", "B")] },
      { weakestLink: true },
    );
    expect(byId(strong).get("A")).toMatchObject({ causes: ["B"] });

    const fine = planSweepDemotions(
      { claims: claims([["A", "DRV"], ["B", "DRV"]]), relationships: [rel("A", "B")] },
      { weakestLink: true },
    );
    expect(fine).toHaveLength(0);
  });

  it("ON: the cap reaches a fixpoint — demoting B makes A's dependency weak too", () => {
    const plan = planSweepDemotions(
      { claims: claims([["A", "VRF"], ["B", "VRF"], ["C", "CNJ"]]), relationships: [rel("A", "B"), rel("B", "C")] },
      { weakestLink: true },
    );
    const m = byId(plan);
    expect(m.size).toBe(2);
    expect(m.get("B")).toMatchObject({ causes: ["C"] });
    expect(m.get("A")).toMatchObject({ causes: ["B"] });
  });

  it("ON: refuted-root demotions still apply and merge (no duplicate rows)", () => {
    const plan = planSweepDemotions(
      { claims: claims([["A", "VRF"], ["B", "RFT"]]), relationships: [rel("A", "B")] },
      { weakestLink: true },
    );
    expect(plan).toHaveLength(1);
    expect(plan[0].causes).toEqual(["B"]);
  });
});

describe("planSweepDemotions — justification sets (ADR-0012, AND within / OR across)", () => {
  const jset = (id: string, claimId: string, members: string[]) => ({ id, claimId, members });

  it("a claim with two sets survives while ONE set is fully healthy", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "RFT" },
        { id: "C", qualityStatus: "VRF" },
      ] as Array<{ id: string; qualityStatus: string }>,
      relationships: [],
      justificationSets: [jset("s1", "A", ["B"]), jset("s2", "A", ["C"])],
    });
    expect(plan).toHaveLength(0);
  });

  it("demotes only when EVERY set fails, with the invalid roots as causes", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "RFT" },
        { id: "C", qualityStatus: "ASR", lifecycleStatus: "superseded" },
      ] as Array<{ id: string; qualityStatus: string; lifecycleStatus?: string }>,
      relationships: [],
      justificationSets: [jset("s1", "A", ["B"]), jset("s2", "A", ["C"])],
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ claimId: "A", to: "OPN" });
    expect(plan[0].causes).toEqual(["B", "C"]);
  });

  it("explicit sets OVERRIDE the implicit depends_on set", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "R", qualityStatus: "RFT" },
        { id: "G", qualityStatus: "VRF" },
      ] as Array<{ id: string; qualityStatus: string }>,
      relationships: [rel("A", "R")],
      justificationSets: [jset("s1", "A", ["G"])],
    });
    expect(plan).toHaveLength(0);
  });

  it("failure propagates through a demoted member, with causes tracing to the roots", () => {
    const plan = planSweepDemotions({
      claims: [
        { id: "A", qualityStatus: "VRF" },
        { id: "B", qualityStatus: "VRF" },
        { id: "R", qualityStatus: "RFT" },
      ] as Array<{ id: string; qualityStatus: string }>,
      relationships: [],
      justificationSets: [jset("s1", "A", ["B"]), jset("s2", "B", ["R"])],
    });
    const m = byId(plan);
    expect(m.size).toBe(2);
    expect(m.get("B")!.causes).toEqual(["R"]);
    expect(m.get("A")!.causes).toEqual(["R"]);
  });

  it("weakestLink evaluates PER SET: one strong set carries a VRF claim", () => {
    const claims = [
      { id: "A", qualityStatus: "VRF" },
      { id: "W", qualityStatus: "CNJ" },
      { id: "S", qualityStatus: "VRF" },
    ] as Array<{ id: string; qualityStatus: string }>;
    const survives = planSweepDemotions(
      { claims, relationships: [], justificationSets: [jset("s1", "A", ["W"]), jset("s2", "A", ["S"])] },
      { weakestLink: true },
    );
    expect(survives).toHaveLength(0);

    const demoted = planSweepDemotions(
      { claims, relationships: [], justificationSets: [jset("s1", "A", ["W"])] },
      { weakestLink: true },
    );
    expect(demoted).toHaveLength(1);
    expect(demoted[0].causes).toEqual(["W"]);
  });
});
