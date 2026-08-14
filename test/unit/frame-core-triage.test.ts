// TDD (red) — ADR-0008 (ADR-0007 Phase 2): grounded obstruction triage.
// RE-CRT §4.9 lands in deriveFrontier: barriers attack targets, VALIDATED
// bypasses defeat barriers, and reinstatement is UNIVERSAL — a target is
// reinstated (FR:RTY) only when EVERY active barrier blocking it is defeated
// (the RE-CRT 6.0 correction: existential reinstatement mis-classified a leaf
// blocked by two barriers with only one defeated). Frontier stays DERIVED,
// never authored.
import { describe, expect, it } from "vitest";

import { deriveFrontier } from "../../src/domain/frame-core.js";

const construction = (id: string) => ({ id, name: id });

describe("grounded obstruction triage (deriveFrontier)", () => {
  it("regression: an undefeated Blocking barrier still yields FR:DED", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [{ id: "o1", severity: "Blocking", blocks: ["c1"] }],
    });
    expect(entry.status).toBe("FR:DED");
    expect(entry.basis).toContain("o1");
  });

  it("regression: an undefeated Partial barrier still yields FR:BLK", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [{ id: "o1", severity: "Partial", blocks: ["c1"] }],
    });
    expect(entry.status).toBe("FR:BLK");
  });

  it("a Blocking barrier defeated by a validated Bypass reinstates the target (FR:RTY)", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [
        { id: "barrier", severity: "Blocking", blocks: ["c1"] },
        { id: "bypass", severity: "Bypass", blocks: [], defeats: ["barrier"] },
      ],
    });
    expect(entry.status).toBe("FR:RTY");
    expect(entry.basis).toEqual(expect.arrayContaining(["barrier", "bypass"]));
  });

  it("UNIVERSAL reinstatement: one undefeated barrier keeps the target blocked", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [
        { id: "b1", severity: "Blocking", blocks: ["c1"] },
        { id: "b2", severity: "Blocking", blocks: ["c1"] },
        { id: "y1", severity: "Bypass", blocks: [], defeats: ["b1"] },
      ],
    });
    expect(entry.status).toBe("FR:DED");
  });

  it("a defeated Blocking + undefeated Partial → FR:BLK (the undefeated barrier governs)", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [
        { id: "hard", severity: "Blocking", blocks: ["c1"] },
        { id: "soft", severity: "Partial", blocks: ["c1"] },
        { id: "y", severity: "Bypass", blocks: [], defeats: ["hard"] },
      ],
    });
    expect(entry.status).toBe("FR:BLK");
  });

  it("an OpenBypass records potential defeat but does NOT reinstate (unvalidated)", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [
        { id: "barrier", severity: "Blocking", blocks: ["c1"] },
        { id: "maybe", severity: "OpenBypass", blocks: [], defeats: ["barrier"] },
      ],
    });
    expect(entry.status).toBe("FR:DED");
  });

  it("bypass rows never block: their blocks entries are ignored in derivation", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [{ id: "y", severity: "Bypass", blocks: ["c1"], defeats: [] }],
    });
    expect(entry.status).toBe("FR:UNT");
  });

  it("a defeated Partial-only target reinstates to FR:RTY", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [
        { id: "soft", severity: "Partial", blocks: ["c1"] },
        { id: "y", severity: "Bypass", blocks: [], defeats: ["soft"] },
      ],
    });
    expect(entry.status).toBe("FR:RTY");
  });

  it("trial outcomes still override the obstruction layer exactly as before", () => {
    const [entry] = deriveFrontier({
      constructions: [construction("c1")],
      obstructions: [
        { id: "barrier", severity: "Blocking", blocks: ["c1"] },
        { id: "y", severity: "Bypass", blocks: [], defeats: ["barrier"] },
      ],
      trials: [{ id: "t1", outcome: "TO:EXC", discharges: "c1" }],
    });
    expect(entry.status).toBe("FR:DED");
    expect(entry.basis).toContain("t1");
  });

  it("untouched targets stay FR:UNT and old-shape inputs (no defeats key) derive as before", () => {
    const entries = deriveFrontier({
      constructions: [construction("c1"), construction("c2")],
      obstructions: [{ id: "o1", severity: "Blocking", blocks: ["c1"] }],
    });
    const byId = new Map(entries.map((e) => [e.strategy, e]));
    expect(byId.get("c1")!.status).toBe("FR:DED");
    expect(byId.get("c2")!.status).toBe("FR:UNT");
  });
});
