// src/domain/kernel — the abstract knowledge-work kernel.
//
// WHY THIS EXISTS
// ───────────────
// Every knowledge-work domain we model (research claim verification, consulting
// engagements, the generic "project") turns out to be the SAME abstract machine
// wearing different nouns: a provenance-tracked transformation over a graph with
// a review/governance overlay. Naming `Problem/Studio/Claim` and
// `Firm/Engagement/Pack` as if they were different *things* collapsed that shared
// structure too early. This module names the structure once.
//
// THE DISCRIMINATOR (load-bearing): the commonality lives in the ROLES and their
// RELATIONS; the divergence lives in the INVARIANTS and lifecycle vocabularies.
// A profile may rename a role and STRENGTHEN it (add fields, add invariants); it
// may never WEAKEN a kernel guarantee. That rule is mechanised here:
// `bindRole`/`bindUnionRole` (profile.ts) spread the kernel shape LAST, so a
// profile physically cannot drop or relax a kernel field.
//
// The ten roles below are the fixed vocabulary. See profile.ts for binding and
// invariants.ts for the verification layer.

import { z } from "zod";

/** The fixed kernel vocabulary. A profile binds every one of these. */
export const KERNEL_ROLES = [
  "scope", // bounds a unit of inquiry            (Project / Engagement / Problem)
  "episode", // an active, possibly nested work session (Workstream·Workshop / Studio·Session)
  "material", // ingested external input             (Document / Source / Work)
  "unit", // an atomized, addressable piece       (KnowledgeFragment / Quotation)
  "assertion", // a derived/produced claim             (Insight·Decision / Claim / Fact)
  "provenance", // an assertion → material/unit link    (SourceReference / Citation / Evidence)
  "review", // a quality gate on an assertion       (ReviewEvent / Verification·Dispute)
  "actor", // who did the work                     (Reviewer·Generator / Agent)
  "artifact", // a packaged output                    (RenderedArtifact / SessionOutput)
  "ledger", // an append-only audit/governance row  (GovernanceFinding / claim_audit_log)
] as const;

export const kernelRole = z.enum(KERNEL_ROLES);
export type KernelRole = (typeof KERNEL_ROLES)[number];

// ── Shared field groups ──────────────────────────────────────────────────────
// Optimistic-concurrency versioning + lifecycle timestamps shared by mutable
// nodes. `version` mirrors the `version` column every persisted entity in this
// repo already carries.
const mutable = {
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  version: z.number().int().nonnegative(),
} as const;

// Append-only nodes (ledger) never carry `updatedAt`/`version` — they are facts,
// not editable state.
const appendOnly = {
  createdAt: z.coerce.date(),
} as const;

// ── Per-role kernel shapes ───────────────────────────────────────────────────
// These are RAW shapes (not assembled ZodObjects) on purpose: `bindRole` spreads
// them LAST over a profile's domain shape, which is what makes the kernel
// guarantees impossible to weaken (spread order = override order).

const scopeShape = {
  id: z.string().min(1),
  // Self-nesting lets a profile express a hierarchy of scopes
  // (Firm → Engagement → Workstream) without inventing new roles.
  parentScopeId: z.string().min(1).optional(),
  title: z.string().min(1),
  ...mutable,
} as const;

const episodeShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  // Self-nesting: Studio → Session, or Workstream → Workshop.
  parentEpisodeId: z.string().min(1).optional(),
  status: z.string().min(1),
  ...mutable,
} as const;

const materialShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  kind: z.string().min(1),
  ...mutable,
} as const;

const unitShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  // OBLIGATION: a unit is always an atomization OF some material.
  materialId: z.string().min(1),
  body: z.string().min(1),
  locator: z.string().min(1).optional(),
  ...mutable,
} as const;

const assertionShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  statement: z.string().min(1),
  // OBLIGATION: an assertion is always attributed to an actor.
  authoredByActorId: z.string().min(1),
  // Open vocabulary at the kernel; a profile STRENGTHENS it to its own enum via
  // an invariant (see problemStudio.ts `lifecycle_vocabulary`).
  lifecycleStatus: z.string().min(1),
  // [0,1] when present; profiles may require it.
  confidence: z.number().min(0).max(1).optional(),
  ...mutable,
} as const;

/** How a provenance edge relates its assertion to its source. */
export const PROVENANCE_RELATIONS = [
  "supports",
  "refutes",
  "cites",
  "derives_from",
  "quotes",
] as const;
export const provenanceRelation = z.enum(PROVENANCE_RELATIONS);

const provenanceShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  // OBLIGATION: provenance always points at the assertion it justifies …
  assertionId: z.string().min(1),
  // … and at a source, whose role is named so referential checks know where to
  // resolve it (material or unit).
  sourceRole: z.enum(["material", "unit"]),
  sourceId: z.string().min(1),
  relation: provenanceRelation,
  locator: z.string().min(1).optional(),
  ...appendOnly,
} as const;

const reviewShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  // OBLIGATION: a review always targets an assertion …
  targetAssertionId: z.string().min(1),
  // … and is always attributed to a reviewing actor.
  reviewerActorId: z.string().min(1),
  outcome: z.string().min(1),
  decidedAt: z.coerce.date(),
  ...appendOnly,
} as const;

const actorShape = {
  id: z.string().min(1),
  // Actors may be global (cross-scope reviewers / shared agents).
  scopeId: z.string().min(1).optional(),
  kind: z.enum(["human", "ai", "system"]),
  name: z.string().min(1),
  ...mutable,
} as const;

const artifactShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  episodeId: z.string().min(1).optional(),
  kind: z.string().min(1),
  status: z.string().min(1),
  // The assertions this artifact was rendered from (may be empty for a raw dump).
  producedFromAssertionIds: z.array(z.string().min(1)).default([]),
  ...mutable,
} as const;

const ledgerShape = {
  id: z.string().min(1),
  scopeId: z.string().min(1),
  // The node this ledger row is about, and its role (so the subject resolves).
  subjectRole: kernelRole,
  subjectId: z.string().min(1),
  action: z.string().min(1),
  actorId: z.string().min(1).optional(),
  at: z.coerce.date(),
  payload: z.record(z.string(), z.unknown()).optional(),
  ...appendOnly,
} as const;

/** Raw kernel shapes, keyed by role. Spread LAST by the binding helpers. */
export const KERNEL_SHAPE = {
  scope: scopeShape,
  episode: episodeShape,
  material: materialShape,
  unit: unitShape,
  assertion: assertionShape,
  provenance: provenanceShape,
  review: reviewShape,
  actor: actorShape,
  artifact: artifactShape,
  ledger: ledgerShape,
} satisfies Record<KernelRole, z.ZodRawShape>;

/** Assembled kernel base objects — the minimal valid shape for each role. */
export const KERNEL_BASE = {
  scope: z.object(scopeShape),
  episode: z.object(episodeShape),
  material: z.object(materialShape),
  unit: z.object(unitShape),
  assertion: z.object(assertionShape),
  provenance: z.object(provenanceShape),
  review: z.object(reviewShape),
  actor: z.object(actorShape),
  artifact: z.object(artifactShape),
  ledger: z.object(ledgerShape),
} satisfies Record<KernelRole, z.ZodObject<z.ZodRawShape>>;

// ── Referential structure ────────────────────────────────────────────────────
// The relations the kernel guarantees. invariants.ts uses this table to verify
// that every reference resolves to a node of an allowed role — this is the
// kernel's foreign-key layer, expressed once instead of per profile.

export interface KernelRelation {
  /** The role whose nodes carry the reference field. */
  from: KernelRole;
  /** The field on the node holding the referenced id (or array of ids). */
  field: string;
  /** Roles the referenced node is allowed to have. */
  to: KernelRole[];
  /** Whether the field must be present. */
  required: boolean;
  /** True when `field` holds an array of ids. */
  array?: boolean;
  /**
   * When the target role is chosen at runtime by another field's value
   * (e.g. provenance.sourceRole picks material|unit for provenance.sourceId).
   */
  roleSelector?: string;
}

export const KERNEL_RELATIONS: KernelRelation[] = [
  { from: "scope", field: "parentScopeId", to: ["scope"], required: false },
  { from: "episode", field: "scopeId", to: ["scope"], required: true },
  { from: "episode", field: "parentEpisodeId", to: ["episode"], required: false },
  { from: "material", field: "scopeId", to: ["scope"], required: true },
  { from: "unit", field: "scopeId", to: ["scope"], required: true },
  { from: "unit", field: "materialId", to: ["material"], required: true },
  { from: "assertion", field: "scopeId", to: ["scope"], required: true },
  { from: "assertion", field: "authoredByActorId", to: ["actor"], required: true },
  { from: "provenance", field: "scopeId", to: ["scope"], required: true },
  { from: "provenance", field: "assertionId", to: ["assertion"], required: true },
  {
    from: "provenance",
    field: "sourceId",
    to: ["material", "unit"],
    required: true,
    roleSelector: "sourceRole",
  },
  { from: "review", field: "scopeId", to: ["scope"], required: true },
  { from: "review", field: "targetAssertionId", to: ["assertion"], required: true },
  { from: "review", field: "reviewerActorId", to: ["actor"], required: true },
  { from: "actor", field: "scopeId", to: ["scope"], required: false },
  { from: "artifact", field: "scopeId", to: ["scope"], required: true },
  { from: "artifact", field: "episodeId", to: ["episode"], required: false },
  {
    from: "artifact",
    field: "producedFromAssertionIds",
    to: ["assertion"],
    required: false,
    array: true,
  },
  { from: "ledger", field: "scopeId", to: ["scope"], required: true },
  { from: "ledger", field: "actorId", to: ["actor"], required: false },
];

// ── Graph representation ─────────────────────────────────────────────────────

/** A node in a knowledge graph: a role tag, an id, and arbitrary domain fields. */
export interface GraphNode {
  role: KernelRole;
  id: string;
  [field: string]: unknown;
}

/** A heterogeneous collection of role-tagged nodes — the thing we validate. */
export type KnowledgeGraph = GraphNode[];
