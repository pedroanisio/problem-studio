// src/domain/profiles — the consulting / engagement domain as a kernel profile.
//
// The same ten kernel roles, bound to the Firm/Engagement/Pack vocabulary. The
// point of putting this NEXT TO problemStudio.ts: the two share the kernel (and
// therefore share the provenance, review, and audit machinery) yet stay
// honestly distinct, because each adds its OWN invariants. Consulting's
// distinguishing rules are governance-as-records and a scope hierarchy — neither
// of which problem-studio has, and neither of which needs a separate kernel.

import { z } from "zod";

import {
  bindRole,
  bindUnionRole,
  defineProfile,
  indexById,
  nodesOf,
  type Invariant,
  type Profile,
} from "../kernel/index.js";

// ── Scope hierarchy vocabulary ───────────────────────────────────────────────
// Firm ⊃ Engagement ⊃ Workstream, expressed via the kernel's self-nesting
// `parentScopeId`. The allowed parent of each level is fixed by an invariant.
export const SCOPE_LEVELS = ["firm", "engagement", "workstream"] as const;
const ALLOWED_PARENT: Record<string, string | null> = {
  firm: null,
  engagement: "firm",
  workstream: "engagement",
};

// ── Invariants ───────────────────────────────────────────────────────────────

const scopeHierarchy: Invariant = {
  id: "cs.scope_hierarchy",
  severity: "error",
  description: "Engagement nests under a firm; workstream nests under an engagement.",
  evaluate(graph) {
    const byId = indexById(graph);
    const out = [];
    for (const s of nodesOf(graph, "scope")) {
      const level = String(s.variant);
      const expectedParent = ALLOWED_PARENT[level];
      const parent = s.parentScopeId ? byId.get(String(s.parentScopeId)) : undefined;

      if (expectedParent === null) {
        if (s.parentScopeId) {
          out.push({
            invariantId: this.id,
            severity: "error" as const,
            role: "scope" as const,
            nodeId: s.id,
            message: `${level} '${s.id}' must be a root scope but has a parent`,
          });
        }
        continue;
      }
      if (!parent) {
        out.push({
          invariantId: this.id,
          severity: "error" as const,
          role: "scope" as const,
          nodeId: s.id,
          message: `${level} '${s.id}' must nest under a '${expectedParent}' scope`,
        });
      } else if (parent.variant !== expectedParent) {
        out.push({
          invariantId: this.id,
          severity: "error" as const,
          role: "scope" as const,
          nodeId: s.id,
          message: `${level} '${s.id}' nests under '${String(parent.variant)}', expected '${expectedParent}'`,
        });
      }
    }
    return out;
  },
};

const publishedRequiresFinalization: Invariant = {
  id: "cs.published_requires_finalization",
  severity: "error",
  description: "A published artifact must carry a governance finalization.",
  evaluate(graph) {
    return nodesOf(graph, "artifact")
      .filter((a) => a.status === "published" && a.governanceFinalized !== true)
      .map((a) => ({
        invariantId: this.id,
        severity: "error" as const,
        role: "artifact" as const,
        nodeId: a.id,
        message: `artifact '${a.id}' is published without governanceFinalized — governance gate not cleared`,
      }));
  },
};

const approvedReviewChecklistComplete: Invariant = {
  id: "cs.approved_review_checklist_complete",
  severity: "warning",
  description: "An approved review should have every checklist item checked.",
  evaluate(graph) {
    const out = [];
    for (const r of nodesOf(graph, "review")) {
      if (r.outcome !== "approved") continue;
      const checklist = Array.isArray(r.checklist) ? (r.checklist as { checked?: boolean }[]) : [];
      if (checklist.some((item) => item.checked !== true)) {
        out.push({
          invariantId: this.id,
          severity: "warning" as const,
          role: "review" as const,
          nodeId: r.id,
          message: `review '${r.id}' is approved but has unchecked checklist items`,
        });
      }
    }
    return out;
  },
};

// ── Profile ──────────────────────────────────────────────────────────────────

export const consultingProfile: Readonly<Profile> = defineProfile({
  id: "consulting",
  title: "Consulting — engagements, packs, governed artifacts",
  invariants: [scopeHierarchy],
  bindings: {
    // Firm ⊃ Engagement ⊃ Workstream, all the SCOPE role at different levels.
    scope: bindUnionRole("scope", "engagementScope", "variant", [
      { tag: "firm" },
      {
        tag: "engagement",
        shape: {
          clientName: z.string().min(1),
          engagementTemplateId: z.string().min(1).optional(),
        },
      },
      { tag: "workstream", shape: { objective: z.string().min(1) } },
    ]),
    // Workshop: a working session within a workstream.
    episode: bindRole("episode", "workshop", {
      agenda: z.string().min(1).optional(),
      facilitatorActorId: z.string().min(1).optional(),
    }),
    // Document: ingested source material.
    material: bindRole("material", "document", {
      uri: z.string().min(1).optional(),
      mimeType: z.string().min(1).optional(),
    }),
    // KnowledgeFragment: an atomized piece of a document.
    unit: bindRole("unit", "knowledgeFragment", {
      fragmentType: z.string().min(1),
    }),
    // PackEntity: the generic reviewable (insight / decision / play / blueprint).
    assertion: bindUnionRole("assertion", "packEntity", "variant", [
      { tag: "insight" },
      { tag: "decision", shape: { rationale: z.string().min(1).optional() } },
      { tag: "play" },
      { tag: "blueprint", shape: { artifactKind: z.string().min(1) } },
    ]),
    // SourceReference: provenance with an optional immutable snapshot hash.
    provenance: bindRole("provenance", "sourceReference", {
      snapshotHash: z.string().min(1).optional(),
    }),
    // ReviewEvent: carries a checklist (see approvedReviewChecklistComplete).
    review: bindRole(
      "review",
      "reviewEvent",
      {
        checklist: z
          .array(z.object({ label: z.string().min(1), checked: z.boolean() }))
          .optional(),
      },
      [approvedReviewChecklistComplete],
    ),
    // Participant: human or AI contributor.
    actor: bindRole("actor", "participant", {
      engagementRole: z.string().min(1).optional(),
    }),
    // RenderedArtifact: gated by governance finalization.
    artifact: bindRole(
      "artifact",
      "renderedArtifact",
      {
        blueprintId: z.string().min(1).optional(),
        generationRunId: z.string().min(1).optional(),
        governanceFinalized: z.boolean().default(false),
      },
      [publishedRequiresFinalization],
    ),
    // GovernanceEvent: audit / waiver / finding / finalization.
    ledger: bindUnionRole("ledger", "governanceEvent", "variant", [
      { tag: "audit" },
      { tag: "waiver", shape: { reason: z.string().min(1) } },
      { tag: "finding", shape: { findingSeverity: z.string().min(1) } },
      { tag: "finalization" },
    ]),
  },
});
