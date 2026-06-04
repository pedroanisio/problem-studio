// src/domain/profiles — the problem-studio domain as a kernel profile.
//
// This is the existing `problems / claims / evidence / verifications / …` model
// re-expressed against the abstract kernel. Nothing here weakens a kernel
// guarantee; everything here is the EXTRA structure that makes claim
// verification correct — the epistemic invariants that distinguish a `claim`
// from a generic `assertion`. Those invariants are the answer to "why not just
// merge the schemas": merging would delete exactly these.

import { z } from "zod";

import {
  bindRole,
  bindUnionRole,
  defineProfile,
  nodesOf,
  type Invariant,
  type Profile,
} from "../kernel/index.js";

// ── Domain vocabularies (the STRENGTHENED enums) ─────────────────────────────
// The kernel leaves assertion.lifecycleStatus an open string; problem-studio
// pins it to the new_model 5-state vocabulary via an invariant below.
export const CLAIM_LIFECYCLE = ["asserted", "assumed", "proven", "refuted", "superseded"] as const;

// ── Role-scoped invariants ───────────────────────────────────────────────────

const lifecycleVocabulary: Invariant = {
  id: "ps.lifecycle_vocabulary",
  severity: "error",
  description: `claim.lifecycleStatus must be one of: ${CLAIM_LIFECYCLE.join(", ")}`,
  evaluate(graph) {
    const allowed = new Set<string>(CLAIM_LIFECYCLE);
    return nodesOf(graph, "assertion")
      .filter((a) => a.variant === "claim" && !allowed.has(String(a.lifecycleStatus)))
      .map((a) => ({
        invariantId: this.id,
        severity: "error" as const,
        role: "assertion" as const,
        nodeId: a.id,
        message: `claim '${a.id}' has lifecycleStatus '${String(a.lifecycleStatus)}', not in [${CLAIM_LIFECYCLE.join(", ")}]`,
      }));
  },
};

const supersededRequiresReplacement: Invariant = {
  id: "ps.superseded_requires_replacement",
  severity: "error",
  description: "A superseded claim must name its replacement and never supersede itself.",
  evaluate(graph) {
    const out = [];
    for (const a of nodesOf(graph, "assertion")) {
      if (a.lifecycleStatus !== "superseded") continue;
      const replacement = a.supersededById;
      if (!replacement) {
        out.push({
          invariantId: this.id,
          severity: "error" as const,
          role: "assertion" as const,
          nodeId: a.id,
          message: `claim '${a.id}' is superseded but has no supersededById`,
        });
      } else if (replacement === a.id) {
        out.push({
          invariantId: this.id,
          severity: "error" as const,
          role: "assertion" as const,
          nodeId: a.id,
          message: `claim '${a.id}' supersedes itself`,
        });
      }
    }
    return out;
  },
};

const canonicalUniqueness: Invariant = {
  id: "ps.canonical_uniqueness",
  severity: "error",
  description: "At most one claim per (scope, canonicalHashValue) — the PALS Phase 0 dedup gate.",
  evaluate(graph) {
    const seen = new Map<string, string>(); // key → first claim id
    const out = [];
    for (const a of nodesOf(graph, "assertion")) {
      const hash = a.canonicalHashValue;
      if (a.variant !== "claim" || !hash) continue;
      const key = `${String(a.scopeId)}::${String(hash)}`;
      const first = seen.get(key);
      if (first) {
        out.push({
          invariantId: this.id,
          severity: "error" as const,
          role: "assertion" as const,
          nodeId: a.id,
          message: `claim '${a.id}' duplicates canonical hash of '${first}' within the same problem`,
        });
      } else {
        seen.set(key, a.id);
      }
    }
    return out;
  },
};

const omissionsDeclared: Invariant = {
  id: "ps.omissions_declared",
  severity: "error",
  description: "A quotation containing an elision marker must declare omissionsPresent.",
  evaluate(graph) {
    return nodesOf(graph, "unit")
      .filter((u) => String(u.body).includes("[...]") && u.omissionsPresent !== true)
      .map((u) => ({
        invariantId: this.id,
        severity: "error" as const,
        role: "unit" as const,
        nodeId: u.id,
        message: `quotation '${u.id}' contains '[...]' but does not declare omissionsPresent (PALS: omissions are never silent)`,
      }));
  },
};

// ── Profile ──────────────────────────────────────────────────────────────────

export const problemStudioProfile: Readonly<Profile> = defineProfile({
  id: "problem-studio",
  title: "Problem Studio — research claim verification",
  invariants: [],
  bindings: {
    // Problem: the top-level research subject.
    scope: bindRole("scope", "problem", {
      domain: z.string().min(1),
      target: z.string().min(1),
      description: z.string().min(1).optional(),
    }),
    // Studio (root episode) → Session (child episode via parentEpisodeId).
    episode: bindUnionRole("episode", "workspace", "variant", [
      {
        tag: "studio",
        shape: {
          name: z.string().min(1),
          goal: z.string().min(1),
          strategy: z.string().min(1).optional(),
          defaultModel: z.string().min(1).optional(),
          defaultBudget: z.number().int().positive().optional(),
        },
      },
      {
        tag: "session",
        shape: {
          sessionFile: z.string().min(1),
          finalAnswer: z.string().optional(),
          expectedAnswer: z.string().optional(),
        },
      },
    ]),
    // Works (bibliographic records) and sources (spec workflow inputs).
    material: bindUnionRole("material", "reference", "variant", [
      {
        tag: "work",
        shape: {
          title: z.string().min(1),
          authorsFreeText: z.array(z.string().min(1)).optional(),
          year: z.number().int().optional(),
          doi: z.string().min(1).optional(),
          isbn: z.string().min(1).optional(),
          url: z.string().url().optional(),
        },
      },
      {
        tag: "source",
        shape: {
          uri: z.string().min(1).optional(),
          retrievedAt: z.coerce.date().optional(),
        },
      },
    ]),
    // Quotation: a passage extracted from a work.
    unit: bindRole(
      "unit",
      "quotation",
      {
        bodyLanguage: z.string().regex(/^[a-z]{2}$/, "ISO 639-1"),
        emphasis: z.string().min(1).optional(),
        omissionsPresent: z.boolean().default(false),
      },
      [omissionsDeclared],
    ),
    // Claim / fact / finding: the asserted units, strengthened with epistemic
    // fields. lifecycleStatus is constrained by the invariant above.
    assertion: bindUnionRole(
      "assertion",
      "claim",
      "variant",
      [
        {
          tag: "claim",
          shape: {
            kind: z.string().min(1),
            domainContext: z.string().min(1),
            confidenceLevel: z.string().min(1).optional(),
            supersededById: z.string().min(1).optional(),
            canonicalHashValue: z.string().min(1).optional(),
          },
        },
        { tag: "fact", shape: { truthValue: z.string().min(1) } },
        { tag: "finding", shape: { outcome: z.string().min(1) } },
      ],
      [lifecycleVocabulary, supersededRequiresReplacement, canonicalUniqueness],
    ),
    // Evidence / citation: the provenance edges.
    provenance: bindUnionRole("provenance", "evidence", "variant", [
      {
        tag: "evidence",
        shape: {
          supports: z.boolean(),
          relevanceScore: z.number().min(0).max(1).optional(),
          evidenceKind: z.string().min(1),
        },
      },
      {
        tag: "citation",
        shape: { citationKind: z.string().min(1), rationale: z.string().min(1).optional() },
      },
    ]),
    // Verification / dispute / resolution / correction: the review surface.
    review: bindUnionRole("review", "adjudication", "variant", [
      { tag: "verification", shape: { verificationMethod: z.string().min(1) } },
      { tag: "dispute", shape: { disputeOutcome: z.string().min(1).optional() } },
      { tag: "resolution", shape: { resolutionKind: z.string().min(1) } },
      { tag: "correction", shape: { correctionKind: z.string().min(1) } },
    ]),
    // Agent: human or AI asserter.
    actor: bindRole("actor", "agent", {
      expertise: z.array(z.string().min(1)).optional(),
      organization: z.string().min(1).optional(),
      modelProvider: z.string().min(1).optional(),
    }),
    // Session output.
    artifact: bindRole("artifact", "sessionOutput"),
    // Claim audit log + deduplication results.
    ledger: bindRole("ledger", "auditEntry"),
  },
});
