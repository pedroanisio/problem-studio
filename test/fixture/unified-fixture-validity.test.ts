// Regression guard for the unified-fixture defects corrected against the
// current FRAME contract. These are structural invariants on the shipped
// fixture — if a future edit reintroduces a stale field, drops derived-fact
// provenance, or re-adds the stray trial strategy key, this fails loudly.
//
// (Validation that the data satisfies the live Zod/DB schemas is covered by the
// loader e2e test; here we lock the specific corrections.)
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  breakthroughClassificationErrors,
  GENERATIVE_OPERATORS,
  STRUCTURAL_OPERATORS,
} from "../../src/domain/frame-core.js";

const fixture = JSON.parse(
  readFileSync("static/fixture/frame-book-ramsey-4n-2_unified.v3.json", "utf8"),
) as {
  agents: Array<Record<string, unknown>>;
  facts: Array<Record<string, unknown>>;
  trials: Array<{ id?: string; strategy?: Record<string, unknown> }>;
};

describe("unified fixture — agent identity (defect: kind:'ai')", () => {
  it("uses the current agent contract: type='ai_model', no stale 'kind'", () => {
    for (const agent of fixture.agents) {
      expect(agent.kind, `agent ${agent.id} still carries stale 'kind'`).toBeUndefined();
      expect(["human", "ai_model"]).toContain(agent.type);
    }
  });
});

describe("unified fixture — derived-fact provenance (defect: missing derivedFromFactIds)", () => {
  const ids = new Set(fixture.facts.map((f) => f.id as string));
  const orderOf = new Map(fixture.facts.map((f, i) => [f.id as string, i]));

  it("every derived fact cites a non-empty, existing, earlier-loaded parent set", () => {
    for (let i = 0; i < fixture.facts.length; i++) {
      const f = fixture.facts[i];
      if (f.kind !== "derived") continue;
      const parents = f.derivedFromFactIds as string[] | undefined;
      expect(Array.isArray(parents) && parents.length > 0, `${f.id} (derived) has no derivedFromFactIds`).toBe(true);
      for (const p of parents!) {
        expect(ids.has(p), `${f.id} cites unknown parent ${p}`).toBe(true);
        // parents must load before children (id-remap depends on load order)
        expect(orderOf.get(p)! < i, `${f.id} parent ${p} is not earlier in the fixture`).toBe(true);
      }
    }
  });
});

describe("unified fixture — trial strategy shape (defect: stray strategy.frontier)", () => {
  it("no trial strategy carries the rejected 'frontier' key", () => {
    for (const t of fixture.trials) {
      expect(t.strategy && "frontier" in t.strategy).toBeFalsy();
    }
  });
});

describe("unified fixture — reference & taxonomy defects (load-blocking)", () => {
  const f = fixture as unknown as {
    claims: Array<{ id: string }>;
    evidence: Array<Record<string, unknown>>;
    gateRecords: Array<Record<string, unknown>>;
    structuralScan: Record<string, unknown>;
  };
  const claimIds = new Set(f.claims.map((c) => c.id));

  it("every evidence.claimId resolves to a claim (not an obstruction/other entity)", () => {
    for (const e of f.evidence) {
      expect(claimIds.has(e.claimId as string), `evidence.claimId ${e.claimId} is not a claim`).toBe(true);
    }
  });

  it("no evidence is internally inconsistent: kind 'computation' is never typed E:WIT", () => {
    for (const e of f.evidence) {
      expect(!(e.kind === "computation" && e.evidenceType === "E:WIT")).toBe(true);
    }
  });

  it("every gate-record carries problemId + a GT-* gate (the schema requires both)", () => {
    for (const g of f.gateRecords) {
      expect(typeof g.problemId).toBe("string");
      expect(["GT-1", "GT-2", "GT-3", "GT-4", "GT-5"]).toContain(g.gate);
    }
  });

  it("structuralScan carries no dangling sessionId (the fixture has no frame-sessions)", () => {
    expect(f.structuralScan.sessionId ?? null).toBeNull();
  });

  it("every proposed-trial directionId (active + superseded) resolves to a defined direction", () => {
    const full = fixture as unknown as {
      directionFrontier: Array<{ directionId: string }>;
      proposedDirectionFrontier: Array<{ directionId: string }>;
      proposedTrials: Array<{ directionId: string }>;
      supersededProposedTrials: Array<{ directionId: string }>;
    };
    const defined = new Set([
      ...full.directionFrontier.map((d) => d.directionId),
      ...full.proposedDirectionFrontier.map((d) => d.directionId),
    ]);
    for (const p of [...full.proposedTrials, ...full.supersededProposedTrials]) {
      expect(defined.has(p.directionId), `directionId ${p.directionId} is not a defined direction`).toBe(true);
    }
  });
});

describe("unified fixture — BCP classifications (B6, BCP-VOCAB §6.3)", () => {
  type Assignment = { operator?: string; status?: string };
  type Classification = {
    id?: string;
    trialId?: string;
    primary?: Assignment;
    generative?: Assignment[];
    qualifies?: boolean;
    nqCode?: string;
    ref?: string;
  };
  const classifications = (fixture as unknown as { breakthroughClassifications?: Classification[] })
    .breakthroughClassifications ?? [];
  const trialIds = new Set(fixture.trials.map((t) => t.id).filter(Boolean) as string[]);

  it("ships at least one qualifying breakthrough and one negative (NQ) control", () => {
    expect(classifications.some((c) => c.qualifies === true)).toBe(true);
    expect(classifications.some((c) => c.qualifies === false && typeof c.nqCode === "string")).toBe(true);
  });

  it("every classification passes the operational-core gating rules (the live validator)", () => {
    for (const c of classifications) {
      expect(breakthroughClassificationErrors(c), `${c.id}: ${JSON.stringify(breakthroughClassificationErrors(c))}`).toEqual([]);
    }
  });

  it("every classification targets an attack (trialId resolves to a defined trial)", () => {
    for (const c of classifications) {
      expect(trialIds.has(c.trialId as string), `${c.id}: trialId ${c.trialId} is not a defined trial`).toBe(true);
    }
  });

  it("primary operators are SBOs; generative operators are GBOs", () => {
    for (const c of classifications) {
      if (c.primary?.operator) {
        expect(STRUCTURAL_OPERATORS as readonly string[]).toContain(c.primary.operator);
      }
      for (const g of c.generative ?? []) {
        if (g.operator) expect(GENERATIVE_OPERATORS as readonly string[]).toContain(g.operator);
      }
    }
  });

  it("PALS's LAW: no assignment is asserted VRF without a primary-source ref", () => {
    for (const c of classifications) {
      const assignments = [c.primary, ...(c.generative ?? [])].filter(Boolean) as Assignment[];
      for (const a of assignments) {
        if (a.status === "VRF") {
          expect(typeof c.ref === "string" && c.ref.length > 0, `${c.id}: VRF assignment lacks a ref`).toBe(true);
        }
      }
    }
  });
});
