// Kernel verification-layer tests.
//
// These cover the two things the kernel promises: (1) every profile is at least
// as strict as the kernel base (no weakening), and (2) validateGraph catches the
// structural + invariant violations each profile cares about. The graphs are
// hand-built so the failure cases are unambiguous.

import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  bindRole,
  bindUnionRole,
  defineProfile,
  validateGraph,
  type GraphNode,
  type KnowledgeGraph,
  type Profile,
} from "../../src/domain/kernel/index.js";
import { problemStudioProfile } from "../../src/domain/profiles/problemStudio.js";
import { consultingProfile } from "../../src/domain/profiles/consulting.js";

const T = new Date("2026-01-01T00:00:00Z");
const mut = { createdAt: T, updatedAt: T, version: 0 };

// ── A complete, valid problem-studio graph ───────────────────────────────────
function psGraph(): KnowledgeGraph {
  return [
    { role: "actor", id: "ag1", kind: "human", name: "Dr X", ...mut },
    { role: "scope", id: "p1", title: "P", domain: "physics", target: "explain X", ...mut },
    { role: "episode", id: "st1", scopeId: "p1", status: "active", variant: "studio", name: "S", goal: "G", ...mut },
    { role: "episode", id: "se1", scopeId: "p1", parentEpisodeId: "st1", status: "done", variant: "session", sessionFile: "s.json", ...mut },
    { role: "material", id: "w1", scopeId: "p1", kind: "work", variant: "work", title: "T", ...mut },
    { role: "unit", id: "u1", scopeId: "p1", materialId: "w1", body: "a passage", bodyLanguage: "en", omissionsPresent: false, ...mut },
    { role: "assertion", id: "c1", scopeId: "p1", statement: "S", authoredByActorId: "ag1", lifecycleStatus: "asserted", variant: "claim", kind: "empirical", domainContext: "ctx", ...mut },
    { role: "provenance", id: "e1", scopeId: "p1", assertionId: "c1", sourceRole: "material", sourceId: "w1", relation: "supports", variant: "evidence", supports: true, evidenceKind: "primary", createdAt: T },
    { role: "review", id: "v1", scopeId: "p1", targetAssertionId: "c1", reviewerActorId: "ag1", outcome: "verified", decidedAt: T, variant: "verification", verificationMethod: "replication", createdAt: T },
    { role: "artifact", id: "a1", scopeId: "p1", episodeId: "se1", kind: "report", status: "draft", ...mut },
    { role: "ledger", id: "l1", scopeId: "p1", subjectRole: "assertion", subjectId: "c1", action: "created", at: T, createdAt: T },
  ];
}

describe("validateGraph — problem-studio profile", () => {
  it("accepts a complete, well-formed graph", () => {
    const report = validateGraph(problemStudioProfile, psGraph());
    expect(report.ok).toBe(true);
    expect(report.structural).toEqual([]);
    expect(report.invariants).toEqual([]);
    expect(report.checked).toBe(11);
  });

  it("flags an assertion with no provenance (kernel O1)", () => {
    const g = psGraph().filter((n) => n.id !== "e1");
    const report = validateGraph(problemStudioProfile, g);
    expect(report.ok).toBe(false);
    expect(report.invariants.some((v) => v.invariantId === "kernel.provenance_coverage")).toBe(true);
  });

  it("flags a dangling reference (referential integrity)", () => {
    const g = psGraph();
    (g.find((n) => n.id === "e1") as GraphNode).assertionId = "ghost";
    const report = validateGraph(problemStudioProfile, g);
    expect(report.ok).toBe(false);
    expect(report.invariants.some((v) => v.invariantId === "kernel.referential_integrity")).toBe(true);
  });

  it("flags a reference resolving to the wrong role", () => {
    const g = psGraph();
    // point evidence.sourceId (sourceRole=material) at the actor node
    (g.find((n) => n.id === "e1") as GraphNode).sourceId = "ag1";
    const report = validateGraph(problemStudioProfile, g);
    expect(report.ok).toBe(false);
    expect(
      report.invariants.some(
        (v) => v.invariantId === "kernel.referential_integrity" && /expected one of/.test(v.message),
      ),
    ).toBe(true);
  });

  it("flags duplicate ids", () => {
    const g = psGraph();
    g.push({ role: "ledger", id: "c1", scopeId: "p1", subjectRole: "scope", subjectId: "p1", action: "x", at: T, createdAt: T });
    const report = validateGraph(problemStudioProfile, g);
    expect(report.invariants.some((v) => v.invariantId === "kernel.unique_ids")).toBe(true);
  });

  it("flags a missing required field structurally", () => {
    const g = psGraph();
    delete (g.find((n) => n.id === "c1") as GraphNode).statement;
    const report = validateGraph(problemStudioProfile, g);
    expect(report.ok).toBe(false);
    expect(report.structural.some((v) => /statement/.test(v.message))).toBe(true);
  });

  it("flags an unknown role", () => {
    const g = psGraph();
    g.push({ role: "nonsense" as never, id: "z1" });
    const report = validateGraph(problemStudioProfile, g);
    expect(report.structural.some((v) => v.invariantId === "kernel.unknown_role")).toBe(true);
  });

  it("rejects a lifecycleStatus outside the claim vocabulary", () => {
    const g = psGraph();
    (g.find((n) => n.id === "c1") as GraphNode).lifecycleStatus = "verified"; // spec word, not new_model
    const report = validateGraph(problemStudioProfile, g);
    expect(report.invariants.some((v) => v.invariantId === "ps.lifecycle_vocabulary")).toBe(true);
  });

  it("requires a superseded claim to name a replacement and not supersede itself", () => {
    const noReplacement = psGraph();
    (noReplacement.find((n) => n.id === "c1") as GraphNode).lifecycleStatus = "superseded";
    expect(
      validateGraph(problemStudioProfile, noReplacement).invariants.some(
        (v) => v.invariantId === "ps.superseded_requires_replacement" && /no supersededById/.test(v.message),
      ),
    ).toBe(true);

    const selfSupersede = psGraph();
    const c1 = selfSupersede.find((n) => n.id === "c1") as GraphNode;
    c1.lifecycleStatus = "superseded";
    c1.supersededById = "c1";
    expect(
      validateGraph(problemStudioProfile, selfSupersede).invariants.some(
        (v) => v.invariantId === "ps.superseded_requires_replacement" && /supersedes itself/.test(v.message),
      ),
    ).toBe(true);
  });

  it("rejects two claims sharing a canonical hash within one problem", () => {
    const g = psGraph();
    (g.find((n) => n.id === "c1") as GraphNode).canonicalHashValue = "deadbeef";
    g.push({ role: "assertion", id: "c2", scopeId: "p1", statement: "S2", authoredByActorId: "ag1", lifecycleStatus: "asserted", variant: "claim", kind: "empirical", domainContext: "ctx", canonicalHashValue: "deadbeef", ...mut });
    g.push({ role: "provenance", id: "e2", scopeId: "p1", assertionId: "c2", sourceRole: "material", sourceId: "w1", relation: "supports", variant: "evidence", supports: true, evidenceKind: "primary", createdAt: T });
    const report = validateGraph(problemStudioProfile, g);
    expect(report.invariants.some((v) => v.invariantId === "ps.canonical_uniqueness")).toBe(true);
  });

  it("requires omissions to be declared in a quotation", () => {
    const g = psGraph();
    (g.find((n) => n.id === "u1") as GraphNode).body = "a passage with [...] cut out";
    const report = validateGraph(problemStudioProfile, g);
    expect(report.invariants.some((v) => v.invariantId === "ps.omissions_declared")).toBe(true);
  });
});

// ── Consulting profile ───────────────────────────────────────────────────────
function csGraph(): KnowledgeGraph {
  return [
    { role: "actor", id: "u1", kind: "human", name: "Partner", ...mut },
    { role: "scope", id: "f1", title: "Acme Advisory", variant: "firm", ...mut },
    { role: "scope", id: "eng1", parentScopeId: "f1", title: "Acme×Client", variant: "engagement", clientName: "Client Co", ...mut },
    { role: "scope", id: "ws1", parentScopeId: "eng1", title: "Cost workstream", variant: "workstream", objective: "cut cost", ...mut },
    { role: "material", id: "d1", scopeId: "ws1", kind: "document", ...mut },
    { role: "unit", id: "kf1", scopeId: "ws1", materialId: "d1", body: "fragment text", fragmentType: "observation", ...mut },
    { role: "assertion", id: "pe1", scopeId: "ws1", statement: "We should consolidate vendors", authoredByActorId: "u1", lifecycleStatus: "proposed", variant: "decision", ...mut },
    { role: "provenance", id: "sr1", scopeId: "ws1", assertionId: "pe1", sourceRole: "unit", sourceId: "kf1", relation: "derives_from", createdAt: T },
    { role: "review", id: "rev1", scopeId: "ws1", targetAssertionId: "pe1", reviewerActorId: "u1", outcome: "approved", decidedAt: T, checklist: [{ label: "sourced", checked: true }], createdAt: T },
    { role: "artifact", id: "art1", scopeId: "ws1", kind: "deck", status: "draft", governanceFinalized: false, ...mut },
    { role: "ledger", id: "gov1", scopeId: "ws1", subjectRole: "artifact", subjectId: "art1", action: "rendered", at: T, variant: "audit", createdAt: T },
  ];
}

describe("validateGraph — consulting profile", () => {
  it("accepts a complete, well-formed engagement graph", () => {
    const report = validateGraph(consultingProfile, csGraph());
    expect(report.ok).toBe(true);
    expect(report.structural).toEqual([]);
    expect(report.invariants).toEqual([]);
  });

  it("enforces the firm ⊃ engagement ⊃ workstream hierarchy", () => {
    const g = csGraph();
    // workstream parented directly to the firm, skipping the engagement level
    (g.find((n) => n.id === "ws1") as GraphNode).parentScopeId = "f1";
    const report = validateGraph(consultingProfile, g);
    expect(report.ok).toBe(false);
    expect(report.invariants.some((v) => v.invariantId === "cs.scope_hierarchy")).toBe(true);
  });

  it("blocks publishing an artifact without governance finalization", () => {
    const g = csGraph();
    (g.find((n) => n.id === "art1") as GraphNode).status = "published";
    const report = validateGraph(consultingProfile, g);
    expect(report.ok).toBe(false);
    expect(report.invariants.some((v) => v.invariantId === "cs.published_requires_finalization")).toBe(true);

    // …and allows it once finalized.
    (g.find((n) => n.id === "art1") as GraphNode).governanceFinalized = true;
    expect(validateGraph(consultingProfile, g).ok).toBe(true);
  });

  it("warns (but does not fail) on an approved review with unchecked items", () => {
    const g = csGraph();
    (g.find((n) => n.id === "rev1") as GraphNode).checklist = [{ label: "sourced", checked: false }];
    const report = validateGraph(consultingProfile, g);
    expect(report.ok).toBe(true); // warning severity does not flip ok
    expect(
      report.invariants.some(
        (v) => v.invariantId === "cs.approved_review_checklist_complete" && v.severity === "warning",
      ),
    ).toBe(true);
  });
});

// ── Binding mechanics ────────────────────────────────────────────────────────
describe("kernel binding guarantees", () => {
  it("merges the kernel shape last so a profile cannot weaken a kernel field", () => {
    // domain tries to make `id` optional; the kernel's required `id` wins.
    const b = bindRole("actor", "weakener", { id: z.string().optional() });
    const ok = b.schema.safeParse({ kind: "human", name: "n", ...mut });
    expect(ok.success).toBe(false); // id still required
  });

  it("rejects a union discriminator that collides with a kernel field", () => {
    expect(() => bindUnionRole("scope", "x", "id", [{ tag: "a" }])).toThrow(/collides/);
  });

  it("rejects a union role with no variants", () => {
    expect(() => bindUnionRole("scope", "x", "variant", [])).toThrow(/at least one variant/);
  });

  it("refuses to define a profile that leaves a role unbound", () => {
    const partial = {
      id: "broken",
      title: "missing ledger",
      invariants: [],
      bindings: { scope: bindRole("scope", "s") },
    } as unknown as Profile;
    expect(() => defineProfile(partial)).toThrow(/does not bind required role/);
  });
});
