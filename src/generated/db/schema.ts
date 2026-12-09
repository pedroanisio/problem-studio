// Drizzle schema — drizzle/frame_core is the SOURCE OF TRUTH for the domain
// (drizzle.config points here). This file reconciles three inputs:
//   1. frame_core  → problems/claims/facts (RESHAPED) + agents, works,
//      quotations, evidence, citations, verifications, findings,
//      claim_resolutions, fact_relationships, disputes, claim_corrections,
//      claim_audit_log  (all DB-level integrity: FK + CHECK + pgEnum).
//   2. data_model      → studios, sessions, problem_fragments, questions,
//      sources  (unchanged shape, app-level integrity).
//   3. infrastructure  → idempotency_keys (for the idempotency middleware).
//
// ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
// error. Absence of output verification is a design defect, not a runtime bug.
// All LLM output must be treated as untrusted and validated explicitly.
// ─────────────────────────────────────────────────────────────────────────
//
// NAMING: frame_core (canonical) tables use camelCase Drizzle property → snake_case
// DB column (PG idiom; wire/Zod stay camelCase). Kept-spec tables retain their
// original camelCase DB columns to avoid a breaking rename of live endpoints.

import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// ═══════════════════════════════════════════════════════════════════════════
// ENUMS — frame_core vocabularies (reinstated). Labels are verbatim from
// frame_core (hyphens preserved) so the DB matches the source of truth.
// ═══════════════════════════════════════════════════════════════════════════
// 'tool' + 'system' close the convergence gap with frame-schema.ts Agent.kind
// (ADR-0004 D5); the ai_model→ai rename stays an open reconciliation item.
export const agentType = pgEnum("agent_type", ["human", "ai_model", "tool", "system"]);
export const agentStatus = pgEnum("agent_status", ["active", "inactive", "retired", "suspended"]);
export const claimKind = pgEnum("claim_kind", [
  "descriptive",
  "interpretive",
  "normative",
  "methodological",
  "empirical",
  "definitional",
  "postulate",
  "hypothesis",
]);
export const claimLifecycleStatus = pgEnum("claim_lifecycle_status", [
  "asserted",
  "assumed",
  "proven",
  "refuted",
  "superseded",
]);
export const confidenceLevel = pgEnum("confidence_level", [
  "speculative",
  "low",
  "moderate",
  "high",
  "verified",
]);
export const qualityStatus = pgEnum("quality_status", ["VRF", "RCL", "ASR", "DRV", "CNJ", "UNK", "OPN", "RFT"]);
export const lifecyclePhase = pgEnum("lifecycle_phase", ["ACT", "CTD", "SUP", "VAC"]);
export const evidenceType = pgEnum("evidence_type", [
  "E:PRF",
  "E:CMP",
  "E:ENM",
  "E:REF",
  "E:DRV",
  "E:WIT",
  "E:RCL",
  "E:HEU",
  "E:AUT",
  "E:CTR",
  "E:NIL",
  "E:COD",
]);
export const provenanceSourceType = pgEnum("provenance_source_type", [
  "primary_text",
  "secondary_literature",
  "archival_record",
  "dataset",
  "interview",
  "observation",
  "derivation",
  "model_output",
  "personal_communication",
  "experimental_result",
  "unknown",
]);
// ADR-0011 (VISION v2): evidence strength tiers + lifecycle.
export const evidenceStrength = pgEnum("evidence_strength", ["witnessed", "checked", "measured", "cited"]);
export const evidenceLifecycle = pgEnum("evidence_lifecycle", ["valid", "voided"]);
export const evidenceKind = pgEnum("evidence_kind", [
  "data",
  "derivation",
  "citation",
  "observation",
  "exemplar",
  "textual-passage",
  "thought-experiment",
  "experiment",
  "expert-opinion",
  // G2: align evidenceKind with evidenceType, which already carries the
  // generated/constructive evidence classes (E:CMP, E:ENM, E:WIT). Without
  // these the `kind` taxonomy was a strict subset of `type` — an internal
  // inconsistency that rejected legitimate computational/enumerative/witness
  // evidence.
  "computation",
  "enumeration",
  "witness",
]);
export const findingOutcome = pgEnum("finding_outcome", [
  "supports",
  "refutes",
  "inconclusive",
  "partial",
]);
export const factTruthValue = pgEnum("fact_truth_value", [
  "true",
  "false",
  "unknown",
  "partially_true",
]);
export const factKind = pgEnum("fact_kind", ["given", "definitional", "constraint", "derived"]);
export const peerReviewStatus = pgEnum("peer_review_status", [
  "peer-reviewed",
  "preprint",
  "unpublished",
  "database",
  "synthesis",
]);
export const factRelationshipType = pgEnum("fact_relationship_type", [
  "supports",
  "contradicts",
  "implies",
  "depends_on",
  "specializes",
  "refines",
]);
export const claimRelationshipType = pgEnum("claim_relationship_type", [
  "implies",
  "depends_on",
  "supports",
  "contradicts",
  "specializes",
  "refines",
]);
export const clauseType = pgEnum("clause_type", ["CL:UNV", "CL:EXT", "CL:POST", "CL:INV", "CL:PRE"]);
export const clauseStatus = pgEnum("clause_status", ["CS:SAT", "CS:VIO", "CS:UCK", "CS:UPV"]);
export const problemVerdict = pgEnum("problem_verdict", ["V:SOL", "V:RUV", "V:IMP", "V:ENC", "V:OPN", "V:UNA"]);
export const nodeVerdict = pgEnum("node_verdict", [
  "PROVED",
  "CONFIRMED",
  "PLAUSIBLE",
  "IMPLAUSIBLE",
  "REFUTED",
  "UNDETERMINED",
  "UNREACHABLE",
]);
export const obstructionKind = pgEnum("obstruction_kind", [
  "Algebraic",
  "NumberTheoretic",
  "Combinatorial",
  "Computational",
  "Cohomological",
  "Spectral",
]);
export const obstructionSeverity = pgEnum("obstruction_severity", ["Blocking", "Partial", "Bypass", "OpenBypass"]);
export const reductionDirection = pgEnum("reduction_direction", ["Sufficient", "Necessary", "Equivalent"]);
export const formalModelType = pgEnum("formal_model_type", [
  "presheaf",
  "spectral-sheaf",
  "cohomology",
  "galois-arithmetic",
  "variance-collapse",
  "solution-profile",
  // ADR-0004 D4: an executable model (payload = model source, trials = runs).
  "simulation",
  "other",
]);
// TRAIL §9.3 artifact types (AR:*), backing trial_artifacts.kind (ADR-0004 D1).
export const artifactKind = pgEnum("artifact_kind", [
  "AR:PSL",
  "AR:CMP",
  "AR:PRF",
  "AR:COD",
  "AR:RED",
  "AR:DAT",
  "AR:FRM",
]);
export const formalModelStatus = pgEnum("formal_model_status", ["Proved", "Framework", "Speculative"]);
export const strategyType = pgEnum("strategy_type", [
  "ST:CON",
  "ST:RED",
  "ST:DEC",
  "ST:SEA",
  "ST:PRB",
  "ST:ALG",
  "ST:OBS",
  "ST:BND",
  "ST:ANA",
  "ST:DEL",
  "ST:VER",
]);
export const trialOutcome = pgEnum("trial_outcome", ["TO:SOL", "TO:PAR", "TO:FAL", "TO:EXC", "TO:DEF", "TO:SUP"]);
export const noveltyCode = pgEnum("novelty_code", ["NV:NEW", "NV:VAR", "NV:RTY", "NV:ISO"]);
// FR:SOL is FRAME's extension to the frozen TRAIL value set (ADR-0030): the
// terminal status of a direction a trial has discharged. Kept last so the
// enum's ordinal order stays stable for existing rows.
export const frontierStatus = pgEnum("frontier_status", ["FR:UNT", "FR:VIA", "FR:PRM", "FR:DED", "FR:BLK", "FR:RTY", "FR:SOL"]);
export const toolClass = pgEnum("tool_class", ["TL:CAS", "TL:FV", "TL:LIT", "TL:SAT", "TL:STO"]);
// Verification phase-checkpoint (frame-vocabulary §B3), orthogonal to `tool`:
// GT-1 literature · GT-2 computation · GT-3 verification (pre-V:SOL) ·
// GT-4 reference · GT-5 persistence. `gate` = checkpoint; `tool` = instrument
// (independent axes — GT-2 fires via TL:CAS or TL:SAT). Never derive gate from tool.
export const gateCode = pgEnum("gate_code", ["GT-1", "GT-2", "GT-3", "GT-4", "GT-5"]);
export const formalizationLevel = pgEnum("formalization_level", ["FL-0", "FL-1", "FL-2", "FL-3", "FL-4"]);
export const terminationReason = pgEnum("termination_reason", ["TM-1", "TM-2", "TM-3", "TM-4", "TM-5", "TM-6"]);
export const compositionPattern = pgEnum("composition_pattern", ["CP-1", "CP-2", "CP-3", "CP-4", "CP-5", "CP-6"]);
export const watchTriggerKind = pgEnum("watch_trigger_kind", [
  "object-found",
  "object-excluded",
  "frontier-advance",
  "peer-review",
  "new-construction",
  "other",
]);
export const watchEffect = pgEnum("watch_effect", [
  "solves-problem",
  "unblocks-direction",
  "excludes-direction",
  "advances-frontier",
  "confirms-fact",
  "refutes-fact",
]);
export const watchStatus = pgEnum("watch_status", ["pending", "triggered", "dismissed"]);
export const workKind = pgEnum("work_kind", [
  "journal-article",
  "book",
  "book-chapter",
  "thesis",
  "report",
  "preprint",
  "conference-paper",
  "newspaper-article",
  "archival-document",
  "film",
  "audio-recording",
  "website",
  "dataset",
  "software",
  // G4: computational-research artifact kinds the bibliographic vocabulary
  // lacked. Distinct from neighbours: a `code-repository` (a VCS repo) is not a
  // released `software` package; a `database` (a queryable corpus, e.g. OEIS) is
  // not a static `dataset`; `unpublished` (a manuscript/note) is not a posted
  // `preprint`.
  "code-repository",
  "database",
  "unpublished",
  // Canonical frame-schema.ts defines Work.kind as an open string and lists
  // `synthesis` and `web` as examples; `source-note` is a note about a source.
  // The implemented enum had narrowed it, rejecting these contract-valid kinds.
  "synthesis",
  "web",
  "source-note",
  "other",
]);
export const citationKind = pgEnum("citation_kind", [
  "extends",
  // FRAME §2.4 Closure — completes the closure-query vocabulary (extends/improves/unifies).
  "improves",
  "unifies",
  "disagrees-with",
  "agrees-with",
  "confirms",
  "refutes",
  "uses-method-of",
  "uses-data-of",
  "obtains-background-from",
  "obtains-support-from",
  "uses-conclusions-from",
  "qualifies",
  "reviews",
  "critiques",
  "compiles",
  "supports",
  "cites-as-authority",
  "cites-as-data-source",
  "cites-as-evidence",
  "cites-as-related",
  "cites-for-information",
  "replies-to",
  "updates",
  "retracts",
]);
export const correctionKind = pgEnum("correction_kind", [
  "correction",
  "erratum",
  "retraction",
  "expression-of-concern",
  "addendum",
]);
export const disputeOutcome = pgEnum("dispute_outcome", [
  "open",
  "resolved",
  "partially_resolved",
  "inconclusive",
]);
// FRAME Phase 0 deduplication. The MVP performs hash-only matching, so the
// match-type vocabulary is intentionally minimal: `no_match` (the canonical
// hash is unique within the problem) and `exact_hash` (a row with the same
// canonical hash already exists). The OWL/SHACL match types from the product
// roadmap (entity_equivalence, property_equivalence, shacl_violation) are
// deferred to Phase 1+ and are NOT enumerated here — adding unused labels would
// imply a capability that does not exist (PALS's LAW: no unverifiable surface).
export const dedupMatchType = pgEnum("dedup_match_type", [
  "no_match",
  "exact_hash",
  // FRAME Phase 1a — flagged via curated entity/property equivalence (never a
  // hard reject; the row is accepted and routed to human review).
  "entity_equivalence",
]);

/** Outcome of a human review of an entity_equivalence verdict (FRAME Phase 1a):
 *  `merged` supersedes the source by the target; `kept_distinct` clears the flag. */
export const dedupReviewOutcome = pgEnum("dedup_review_outcome", ["merged", "kept_distinct"]);
export const reviewStatus = pgEnum("review_status", ["pending", "accepted", "rejected"]);
export const ontologyAxiomType = pgEnum("ontology_axiom_type", [
  "entity_equivalence",
  "property_equivalence",
  "entity_subsumption",
  "property_subsumption",
  "domain",
  "range",
  "disjoint_with",
]);
export const reasoningInferenceType = pgEnum("reasoning_inference_type", [
  "entity_equivalence",
  "property_equivalence",
  "entity_subsumption",
  "property_subsumption",
  "domain",
  "range",
  "shacl_violation",
]);
export const tenantStatus = pgEnum("tenant_status", ["active", "suspended", "offboarding"]);

// ═══════════════════════════════════════════════════════════════════════════
// SAAS CONTROL PLANE — tenant lifecycle and tenant-scoped identity bindings.
// Additive foundation for docs/architecture/saas-readiness-architecture.md Appendix A.1.
// ═══════════════════════════════════════════════════════════════════════════
export const tenants = pgTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    status: tenantStatus("status").notNull().default("active"),
    plan: text("plan").notNull().default("free"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byStatus: index("tenants_status_idx").on(t.status),
    byPlan: index("tenants_plan_idx").on(t.plan),
  }),
);

export const memberships = pgTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    role: text("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byTenant: index("memberships_tenant_idx").on(t.tenantId),
    byUser: index("memberships_user_idx").on(t.userId),
    uq: uniqueIndex("memberships_tenant_user_uq").on(t.tenantId, t.userId),
    roleAllowed: check("memberships_role_allowed", sql`${t.role} IN ('admin', 'researcher', 'viewer')`),
  }),
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    hash: text("hash").notNull(),
    // Non-secret identifier shown in the panel (e.g. "psk_live_ab12cd"); lets an
    // operator recognize a key without exposing the secret (only the hash is stored).
    prefix: text("prefix").notNull(),
    label: text("label"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => ({
    byTenant: index("api_keys_tenant_idx").on(t.tenantId),
    byRevoked: index("api_keys_revoked_idx").on(t.revokedAt),
    hashUnique: uniqueIndex("api_keys_hash_uq").on(t.hash),
  }),
);

// Self-service identity (ADR-0018): users who registered through /auth/register.
// GLOBAL rows (login is by email across tenants); tenantId names the personal
// tenant provisioned at registration. Only the scrypt hash is stored.
export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    emailUnique: uniqueIndex("users_email_uq").on(t.email),
    byTenant: index("users_tenant_idx").on(t.tenantId),
  }),
);

// Per-tenant disaster-recovery TARGETS. Control-plane (not RLS-scoped); managed
// only by ops_admin. `enforcement` is 'advisory' until the platform differentiates
// DR per tenant — the API records the target without manufacturing an SLA it cannot
// honor (see docs/architecture/admin-control-plane-api-spec.md §F).
export const tenantRecoveryPolicies = pgTable(
  "tenant_recovery_policies",
  {
    tenantId: text("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    rpoMinutes: integer("rpo_minutes"),
    rtoMinutes: integer("rto_minutes"),
    backupExpiryWindowDays: integer("backup_expiry_window_days"),
    restoreDrillIntervalDays: integer("restore_drill_interval_days"),
    enforcement: text("enforcement").notNull().default("advisory"),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    enforcementAllowed: check(
      "tenant_recovery_policies_enforcement_allowed",
      sql`${t.enforcement} IN ('advisory', 'enforced')`,
    ),
  }),
);

export const tenantModelConfigs = pgTable(
  "tenant_model_configs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    service: text("service").notNull(),
    endpointUrl: text("endpoint_url").notNull(),
    apiKeyEnvVar: text("api_key_env_var"),
    authHeaderName: text("auth_header_name").notNull().default("authorization"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byTenant: index("tenant_model_configs_tenant_idx").on(t.tenantId),
    byService: index("tenant_model_configs_service_idx").on(t.service),
    uq: uniqueIndex("tenant_model_configs_tenant_service_uq").on(t.tenantId, t.service),
    serviceAllowed: check("tenant_model_configs_service_allowed", sql`${t.service} IN ('canonical_extractor', 'owl_reasoner', 'doc_ray', 'scrapper')`),
    authHeaderAllowed: check("tenant_model_configs_auth_header_allowed", sql`${t.authHeaderName} <> ''`),
  }),
);

export const tenantDeletionCertificates = pgTable(
  "tenant_deletion_certificates",
  {
    id: text("id").primaryKey(),
    deletedTenantId: text("tenant_id").notNull(),
    tenantName: text("tenant_name").notNull(),
    requestedBy: text("requested_by"),
    status: text("status").notNull().default("completed"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull(),
    backupExpiresAt: timestamp("backup_expires_at", { withTimezone: true }).notNull(),
    backupExpiryWindowDays: integer("backup_expiry_window_days").notNull().default(30),
    verificationSummary: jsonb("verification_summary").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byTenant: index("tenant_deletion_certificates_tenant_idx").on(t.deletedTenantId),
    byDeletedAt: index("tenant_deletion_certificates_deleted_at_idx").on(t.deletedAt),
    byBackupExpiresAt: index("tenant_deletion_certificates_backup_expires_at_idx").on(t.backupExpiresAt),
    statusAllowed: check("tenant_deletion_certificates_status_allowed", sql`${t.status} IN ('completed')`),
    backupWindowPositive: check("tenant_deletion_certificates_backup_window_positive", sql`${t.backupExpiryWindowDays} >= 0`),
  }),
);

// ═══════════════════════════════════════════════════════════════════════════
// CORE DOMAIN — frame_core (canonical). RESHAPED from the spec.
// ═══════════════════════════════════════════════════════════════════════════

/** frame_core PART 2 — the problem/domain being researched. */
export const problems = pgTable("problems", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  domain: text("domain").notNull(),
  target: text("target").notNull(),
  statement: text("statement"),
  formalizationLevel: text("formalization_level"),
  context: jsonb("context"),
  assumptions: jsonb("assumptions"),
  rules: jsonb("rules"),
  constants: jsonb("constants"),
  interpretations: jsonb("interpretations"),
  model: jsonb("model"),
  maxDepth: integer("max_depth"),
  problemVerdict: problemVerdict("problem_verdict").notNull().default("V:UNA"),
  verdictConfidence: numeric("verdict_confidence", { precision: 3, scale: 2 }).notNull().default("0.00"),
  verdictBasis: text("verdict_basis"),
  // EPCL §7.1 parameter_range: the problem's own parameter region, compared
  // against a cited existence proof's range when issuing V:ENC (RULE V-9/VU-2).
  parameterRange: text("parameter_range"),
  description: text("description"), // reinstated from frame_core
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  version: integer("version").notNull().default(1),
}, (t) => ({
  byTenant: index("problems_tenant_idx").on(t.tenantId),
  byProblemVerdict: index("problems_problem_verdict_idx").on(t.problemVerdict),
  verdictConfidenceRange: check(
    "problems_verdict_confidence_range",
    sql`${t.verdictConfidence} >= 0 AND ${t.verdictConfidence} <= 1`,
  ),
  solvedRequiresFullConfidence: check(
    "problems_solved_requires_full_confidence",
    sql`${t.problemVerdict} <> 'V:SOL' OR ${t.verdictConfidence} = 1`,
  ),
  maxDepthRange: check("problems_max_depth_range", sql`${t.maxDepth} IS NULL OR ${t.maxDepth} >= 0`),
}));

/** frame_core PART 2 — human and AI asserters. PII-bearing (see docs). */
export const agents = pgTable(
  "agents",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    type: agentType("type").notNull(),
    name: text("name").notNull(),
    status: agentStatus("status").notNull().default("active"),
    email: text("email"), // [PII]
    organization: text("organization"), // [PII]
    role: text("role"),
    expertise: text("expertise").array(),
    credentials: jsonb("credentials"), // [PII] extension point
    // G3: first-class model identity for AI agents (e.g. "claude-opus-4-8").
    // The provider/version/family split alone could not hold the canonical
    // model id an agent reports.
    model: text("model"),
    modelProvider: text("model_provider"),
    modelVersion: text("model_version"),
    modelFamily: text("model_family"),
    systemPrompt: text("system_prompt"),
    temperature: numeric("temperature", { precision: 3, scale: 2 }),
    maxTokens: integer("max_tokens"),
    trustScore: numeric("trust_score", { precision: 3, scale: 2 }),
    totalAssertions: integer("total_assertions").default(0),
    confirmedAssertions: integer("confirmed_assertions").default(0),
    refutedAssertions: integer("refuted_assertions").default(0),
    disputedAssertions: integer("disputed_assertions").default(0),
    // G3: activity timestamps are optional — an agent can be registered from
    // identity alone (name + model). Requiring first/last-seen forced callers
    // to invent activity windows just to create the record.
    firstSeen: timestamp("first_seen", { withTimezone: true }),
    lastSeen: timestamp("last_seen", { withTimezone: true }),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    notes: text("notes"), // [PII]
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("agents_tenant_idx").on(t.tenantId),
    byType: index("agents_type_idx").on(t.type),
    byStatus: index("agents_status_idx").on(t.status),
    temperatureRange: check(
      "agents_temperature_range",
      sql`${t.temperature} IS NULL OR (${t.temperature} >= 0 AND ${t.temperature} <= 2)`,
    ),
    trustScoreRange: check(
      "agents_trust_score_range",
      sql`${t.trustScore} IS NULL OR (${t.trustScore} >= 0 AND ${t.trustScore} <= 1)`,
    ),
  }),
);

/** frame_core PART 3 — unverified assertions (RESHAPED, reinstated columns). */
export const claims = pgTable(
  "claims",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    statement: text("statement").notNull(),
    formalExpression: text("formal_expression"),
    domainContext: text("domain_context").notNull(),
    kind: claimKind("kind").notNull(),
    qualityStatus: qualityStatus("quality_status").notNull().default("ASR"),
    lifecyclePhase: lifecyclePhase("lifecycle_phase").notNull().default("ACT"),
    // Dual confidence (reinstated from frame_core).
    confidenceLevel: confidenceLevel("confidence_level"),
    confidenceScore: numeric("confidence_score", { precision: 3, scale: 2 }),
    confidenceRationale: text("confidence_rationale"),
    // Structured provenance (reinstated).
    provenanceSourceType: provenanceSourceType("provenance_source_type"),
    provenanceSourceLabel: text("provenance_source_label"),
    provenanceSourceUrl: text("provenance_source_url"),
    provenanceRetrievedAt: timestamp("provenance_retrieved_at", { withTimezone: true }),
    // Lifecycle (reinstated frame_core 5-state vocabulary).
    lifecycleStatus: claimLifecycleStatus("lifecycle_status").notNull().default("asserted"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
    supersededBy: text("superseded_by").references((): AnyPgColumn => claims.id),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    supersessionReason: text("supersession_reason"),
    // ADR-0010 (FRAME-VISION validity context): what this claim was true OF.
    assumptions: jsonb("assumptions"),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    // ADR-0011: the operational falsifier (optional until the Batch-4 flip).
    falsifier: text("falsifier"),
    // ADR-0013 (bounded review): criticality is authored; dirty is SYSTEM-SET
    // (any change to evidence/sets/state marks the claim and its dependents)
    // and cleared by the sweep's revalidation.
    critical: boolean("critical").notNull().default(false),
    dirty: boolean("dirty").notNull().default(false),
    dirtiedAt: timestamp("dirtied_at", { withTimezone: true }),
    // ADR-0014: quarantined is SYSTEM-SET by an unresolved conflict; minStrength
    // is the claim's declared evidence bar (gates VRF/DRV transitions).
    quarantined: boolean("quarantined").notNull().default(false),
    minStrength: evidenceStrength("min_strength"),
    // ADR-0030 (A3): write-path provenance. `withTenant` sets `app.write_path`
    // per transaction and a trigger stamps it here, so a row written by
    // something other than the API reads 'direct' rather than blending in.
    // Server-derived: the API refuses a client-supplied value, because a writer
    // that can set its own provenance provides no provenance at all.
    writePath: text("write_path"),
    // FRAME Phase 0 deduplication (hash-only). canonicalForm is the normalized
    // statement; canonicalHashValue is its SHA-256. Both are server-computed
    // (see src/domain/dedup.ts) — never accepted from the request body.
    canonicalForm: text("canonical_form"),
    canonicalHashValue: text("canonical_hash_value"),
    deduplicationConfidence: numeric("deduplication_confidence", { precision: 3, scale: 2 }),
    deduplicatedAt: timestamp("deduplicated_at", { withTimezone: true }),
    // FRAME Phase 1a semantic dedup — explicit canonical triple (subject·
    // predicate·object). Curated/explicit only (no LLM extraction in this tier);
    // consumed by the semantic near-duplicate gate together with the
    // entity_equivalences / property_equivalences tables below.
    subject: text("subject"),
    predicate: text("predicate"),
    object: text("object"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("claims_tenant_idx").on(t.tenantId),
    byProblem: index("claims_problem_id_idx").on(t.problemId),
    byAgent: index("claims_agent_id_idx").on(t.agentId),
    byQualityState: index("claims_quality_state_idx").on(t.problemId, t.qualityStatus, t.lifecyclePhase),
    byLifecycle: index("claims_lifecycle_status_idx").on(t.lifecycleStatus),
    byKind: index("claims_kind_idx").on(t.kind),
    bySuperseded: index("claims_superseded_by_idx").on(t.supersededBy),
    // DB-level dedup guard: at most one claim per (problem, canonical hash).
    // Partial — legacy rows with a NULL hash are exempt. App-level check in the
    // CRUD factory is the primary enforcement; this is defense in depth.
    uniqCanonical: uniqueIndex("claims_problem_canonical_hash_uniq")
      .on(t.problemId, t.canonicalHashValue)
      .where(sql`${t.canonicalHashValue} IS NOT NULL`),
    // frame_core constraints (reinstated).
    supersededRequiresReplacement: check(
      "lifecycle_superseded_requires_replacement",
      sql`${t.lifecycleStatus} <> 'superseded' OR ${t.supersededBy} IS NOT NULL`,
    ),
    noSelfSupersession: check("no_self_supersession", sql`${t.supersededBy} <> ${t.id}`),
    atLeastOneConfidence: check(
      "at_least_one_confidence",
      sql`${t.confidenceLevel} IS NOT NULL OR ${t.confidenceScore} IS NOT NULL`,
    ),
    confidenceScoreRange: check(
      "claims_confidence_score_range",
      sql`${t.confidenceScore} IS NULL OR (${t.confidenceScore} >= 0 AND ${t.confidenceScore} <= 1)`,
    ),
    legalClaimState: check(
      "claims_legal_frame_state",
      sql`(${t.qualityStatus} <> 'UNK' OR ${t.lifecyclePhase} = 'ACT')
        AND (${t.qualityStatus} <> 'OPN' OR ${t.lifecyclePhase} IN ('ACT', 'SUP'))
        AND (${t.qualityStatus} <> 'RFT' OR ${t.lifecyclePhase} = 'SUP')`,
    ),
  }),
);

/** frame_core PART 4 — canonical bibliographic records. */
export const works = pgTable(
  "works",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    kind: workKind("kind").notNull(),
    title: text("title").notNull(),
    authorsFreeText: text("authors_free_text").array(),
    year: integer("year"),
    venue: text("venue"),
    publisher: text("publisher"),
    doi: text("doi"),
    isbn: text("isbn"),
    issn: text("issn"),
    url: text("url"),
    language: text("language"),
    pageCount: integer("page_count"),
    translationOf: text("translation_of").references((): AnyPgColumn => works.id),
    editionOf: text("edition_of").references((): AnyPgColumn => works.id),
    authority: text("authority"),
    peerReview: peerReviewStatus("peer_review"),
    // EPCL §7.1 parameter_range + VU-2 entailment: when this work is cited as an
    // existence proof for a V:ENC verdict, parameterRange states the range it
    // covers and coversParameterRange is the explicit, auditable assertion that
    // the range subsumes the problem's (keyword presence is not entailment).
    parameterRange: text("parameter_range"),
    coversParameterRange: boolean("covers_parameter_range"),
    // FRAME Phase 4 — stable external identifier (e.g. "arxiv:2401.00001",
    // "pubmed:38000000"); makes bulk import idempotent.
    externalId: text("external_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("works_tenant_idx").on(t.tenantId),
    doiUnique: uniqueIndex("works_doi_uq").on(t.doi),
    isbnUnique: uniqueIndex("works_isbn_uq").on(t.isbn),
    externalIdUnique: uniqueIndex("works_external_id_uq")
      .on(t.externalId)
      .where(sql`${t.externalId} IS NOT NULL`),
    byKind: index("works_kind_idx").on(t.kind),
    byYear: index("works_year_idx").on(t.year),
    byPeerReview: index("works_peer_review_idx").on(t.peerReview),
    yearRange: check(
      "works_year_range",
      sql`${t.year} IS NULL OR (${t.year} >= 0 AND ${t.year} <= 2100)`,
    ),
    languageFormat: check(
      "works_language_iso639",
      sql`${t.language} IS NULL OR ${t.language} ~ '^[a-z]{2}$'`,
    ),
    noSelfTranslation: check("works_no_self_translation", sql`${t.translationOf} <> ${t.id}`),
    noSelfEdition: check("works_no_self_edition", sql`${t.editionOf} <> ${t.id}`),
  }),
);

/** frame_core PART 5 — passages from works. */
export const quotations = pgTable(
  "quotations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    workId: text("work_id")
      .notNull()
      .references(() => works.id),
    locator: text("locator").notNull(),
    // ADR-0005 — resolvable evidence: a structured pointer into doc-ray
    // (documentId + sentence ordinals) or scrapper (captureId). Nullable:
    // physical sources keep only the free-text locator above.
    sourceLocator: jsonb("source_locator"),
    // Server-set by POST /quotations/{id}/resolve — never writable via CRUD.
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedMatch: boolean("resolved_match"),
    resolvedDigest: text("resolved_digest"),
    body: text("body").notNull(),
    bodyLanguage: text("body_language").notNull(),
    emphasis: text("emphasis"),
    omissionsPresent: boolean("omissions_present").notNull().default(false),
    translatedFrom: text("translated_from").references((): AnyPgColumn => quotations.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("quotations_tenant_idx").on(t.tenantId),
    byWork: index("quotations_work_id_idx").on(t.workId),
    byProblem: index("quotations_problem_id_idx").on(t.problemId),
    bodyLanguageFormat: check("quotations_body_language_iso639", sql`${t.bodyLanguage} ~ '^[a-z]{2}$'`),
    // PALS: omissions declared, never silent.
    omissionsDeclared: check(
      "quotations_omissions_declared",
      sql`${t.body} NOT ILIKE '%[...]%' OR ${t.omissionsPresent} = true`,
    ),
    noSelfTranslation: check("quotations_no_self_translation", sql`${t.translatedFrom} <> ${t.id}`),
  }),
);

/** frame_core PART 6 — works (optionally quotations) supporting/refuting a claim. */
export const evidence = pgTable(
  "evidence",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    // G1: a source work is optional. Generated evidence (computation,
    // derivation, enumeration, witness) has no work to cite — requiring one
    // forced every piece of evidence to be a citation.
    workId: text("work_id").references(() => works.id),
    quotationId: text("quotation_id").references(() => quotations.id),
    locator: text("locator"),
    supports: boolean("supports").notNull(),
    relevanceScore: numeric("relevance_score", { precision: 3, scale: 2 }),
    kind: evidenceKind("kind").notNull(),
    evidenceType: evidenceType("evidence_type").notNull().default("E:HEU"),
    extractedText: text("extracted_text"),
    /**
     * ADR-0033: the execution that produced this evidence.
     *
     * FRAME-VISION preserves "the PATH that produced the conclusion", and this
     * was the one missing joint: `trial_artifacts` bound an execution to its
     * outputs and claims bound to evidence, but nothing bound evidence to a run.
     *
     * NULLABLE by design — a hand derivation, an import or a pinned citation
     * legitimately has no execution. SET NULL rather than CASCADE: evidence is
     * the record that something was believed on a basis, and deleting the basis
     * must not erase the belief. The sweep then reports the row as unlinked,
     * which is the truth.
     */
    trialId: text("trial_id").references(() => trials.id, { onDelete: "set null" }),
    addedByAgentId: text("added_by_agent_id")
      .notNull()
      .references(() => agents.id),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull(),
    note: text("note"),
    // ADR-0011 (VISION v2 evidence discipline): tier, environment binding for
    // `measured`, the valid→voided lifecycle, and negative-result certificates.
    strength: evidenceStrength("strength"),
    environment: jsonb("environment"),
    lifecycle: evidenceLifecycle("lifecycle").notNull().default("valid"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidNote: text("void_note"),
    certificateRef: text("certificate_ref"),
    certificateManifestRoot: text("certificate_manifest_root"),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("evidence_tenant_idx").on(t.tenantId),
    byClaim: index("evidence_claim_id_idx").on(t.claimId),
    byWork: index("evidence_work_id_idx").on(t.workId),
    byKind: index("evidence_kind_idx").on(t.kind),
    relevanceRange: check(
      "evidence_relevance_range",
      sql`${t.relevanceScore} IS NULL OR (${t.relevanceScore} >= 0 AND ${t.relevanceScore} <= 1)`,
    ),
    // G1: evidence must be substantiated, but a free-text `note` is a valid
    // substantiation for generated evidence (which has no work to anchor into).
    // Previously only a precise textual anchor satisfied this, rejecting
    // computation/derivation/enumeration/witness evidence that describes itself.
    anchorPresent: check(
      "evidence_anchor_present",
      sql`${t.quotationId} IS NOT NULL OR ${t.locator} IS NOT NULL OR ${t.extractedText} IS NOT NULL OR ${t.note} IS NOT NULL`,
    ),
  }),
);

export const claimRelationships = pgTable(
  "claim_relationships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    fromClaimId: text("from_claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    toClaimId: text("to_claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    type: claimRelationshipType("type").notNull(),
    // ADR-0014: conflict resolution, recorded on the contradicts edge itself.
    conflictResolution: text("conflict_resolution"),
    conflictResolvedAt: timestamp("conflict_resolved_at", { withTimezone: true }),
    // ADR-0021: the acting session, recorded on `depends_on` edges — the edge
    // type ADR-0012 treats as justification. Null on `contradicts`, which is
    // deliberately ungated (recording a contradiction is how a quarantine is
    // resolved) and on rows predating the requirement.
    frameSessionId: text("frame_session_id"),
    rationale: text("rationale"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("claim_relationships_tenant_idx").on(t.tenantId),
    bySession: index("claim_relationships_frame_session_idx").on(t.frameSessionId),
    byProblem: index("claim_relationships_problem_idx").on(t.problemId),
    byFrom: index("claim_relationships_from_idx").on(t.fromClaimId),
    byTo: index("claim_relationships_to_idx").on(t.toClaimId),
    uniqRelationship: uniqueIndex("claim_relationships_uniq").on(t.problemId, t.fromClaimId, t.toClaimId, t.type),
    noSelfRelationship: check("claim_relationships_no_self_ref", sql`${t.fromClaimId} <> ${t.toClaimId}`),
  }),
);

export const clauses = pgTable(
  "clauses",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    claimId: text("claim_id").references(() => claims.id, { onDelete: "set null" }),
    type: clauseType("type").notNull(),
    statement: text("statement").notNull(),
    status: clauseStatus("status").notNull().default("CS:UCK"),
    verdictCritical: boolean("verdict_critical").notNull(),
    evidence: evidenceType("evidence"),
    nodeVerdict: nodeVerdict("node_verdict"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("clauses_tenant_idx").on(t.tenantId),
    byProblem: index("clauses_problem_idx").on(t.problemId),
    byClaim: index("clauses_claim_idx").on(t.claimId),
    byStatus: index("clauses_status_idx").on(t.problemId, t.status),
    byNodeVerdict: index("clauses_node_verdict_idx").on(t.problemId, t.nodeVerdict),
  }),
);

export const clauseStatusUpdates = pgTable(
  "clause_status_updates",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    clauseId: text("clause_id")
      .notNull()
      .references(() => clauses.id, { onDelete: "cascade" }),
    previousStatus: clauseStatus("previous_status"),
    status: clauseStatus("status").notNull(),
    evidence: evidenceType("evidence"),
    toolRef: text("tool_ref"),
    note: text("note"),
    at: timestamp("at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("clause_status_updates_tenant_idx").on(t.tenantId),
    byClause: index("clause_status_updates_clause_idx").on(t.clauseId),
    byAt: index("clause_status_updates_at_idx").on(t.at),
  }),
);

export const constructions = pgTable(
  "constructions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    inputSpec: text("input_spec").notNull(),
    outputSpec: text("output_spec").notNull(),
    method: text("method").notNull(),
    coverage: text("coverage").notNull(),
    operator: text("operator"),
    failureAt: jsonb("failure_at"),
    referenceIds: text("reference_ids").array(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("constructions_tenant_idx").on(t.tenantId),
    byProblem: index("constructions_problem_idx").on(t.problemId),
    byOperator: index("constructions_operator_idx").on(t.operator),
  }),
);

export const obstructions = pgTable(
  "obstructions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    claimId: text("claim_id").references(() => claims.id, { onDelete: "set null" }),
    kind: obstructionKind("kind").notNull(),
    description: text("description").notNull(),
    formalStatement: text("formal_statement").notNull(),
    severity: obstructionSeverity("severity").notNull(),
    blocks: text("blocks").array().notNull(),
    // ADR-0008: RE-CRT β (type↔β invariant app-enforced) + validated-bypass
    // defeat edges (bipartite: only (Open)Bypass rows carry them, only
    // Blocking/Partial rows are targets — which makes defeat cycles
    // structurally impossible, RE-CRT v6.1).
    blockingStrength: numeric("blocking_strength", { precision: 3, scale: 2 }),
    defeats: text("defeats").array().notNull().default(sql`'{}'::text[]`),
    qualityStatus: qualityStatus("quality_status").notNull().default("VRF"),
    evidenceType: evidenceType("evidence_type").notNull().default("E:PRF"),
    verifiedBy: text("verified_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("obstructions_tenant_idx").on(t.tenantId),
    byProblem: index("obstructions_problem_idx").on(t.problemId),
    byClaim: index("obstructions_claim_idx").on(t.claimId),
    bySeverity: index("obstructions_severity_idx").on(t.problemId, t.severity),
  }),
);

export const reductions = pgTable(
  "reductions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    from: text("from").notNull(),
    to: text("to").notNull(),
    direction: reductionDirection("direction").notNull(),
    referenceWorkId: text("reference_work_id").references(() => works.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("reductions_tenant_idx").on(t.tenantId),
    byProblem: index("reductions_problem_idx").on(t.problemId),
    byDirection: index("reductions_direction_idx").on(t.problemId, t.direction),
  }),
);

export const formalModels = pgTable(
  "formal_models",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    modelType: formalModelType("model_type").notNull(),
    payload: jsonb("payload").notNull(),
    status: formalModelStatus("status").notNull(),
    verification: text("verification"),
    // EPCL §7.1 parameter_range + VU-2 entailment for the existence-proof path of
    // a V:ENC verdict (see works.parameterRange). A FormalModel with
    // status='Proved', a non-empty parameterRange, and coversParameterRange=true
    // is a valid existence proof covering the problem's parameters.
    parameterRange: text("parameter_range"),
    coversParameterRange: boolean("covers_parameter_range"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("formal_models_tenant_idx").on(t.tenantId),
    byProblem: index("formal_models_problem_idx").on(t.problemId),
    byStatus: index("formal_models_status_idx").on(t.problemId, t.status),
  }),
);

/** frame_core PART 7 — CiTO-aligned typed claim→work relationship. */
export const citations = pgTable(
  "citations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    citingClaimId: text("citing_claim_id")
      .notNull()
      .references(() => claims.id),
    citedWorkId: text("cited_work_id")
      .notNull()
      .references(() => works.id),
    citedQuotationId: text("cited_quotation_id").references(() => quotations.id),
    kind: citationKind("kind").notNull(),
    rationale: text("rationale"),
    // ADR-0011 reading receipts: the read event — unset means "pointer, not evidence".
    readAt: timestamp("read_at", { withTimezone: true }),
    citingSection: text("citing_section"),
    citingLocator: text("citing_locator"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("citations_tenant_idx").on(t.tenantId),
    byCitingClaim: index("citations_citing_claim_id_idx").on(t.citingClaimId),
    byCitedWork: index("citations_cited_work_id_idx").on(t.citedWorkId),
    byKind: index("citations_kind_idx").on(t.kind),
  }),
);

/** frame_core PART 8 — verifications (canonical frame_core shape: result-based). */
export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    verifiedByAgentId: text("verified_by_agent_id")
      .notNull()
      .references(() => agents.id),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull(),
    verificationMethod: text("verification_method").notNull(),
    result: boolean("result").notNull(),
    confidenceFromVerification: confidenceLevel("confidence_from_verification").notNull(),
    reproducible: boolean("reproducible"),
    reproducibilityNotes: text("reproducibility_notes"),
    notes: text("notes"),
    // ADR-0010: pin the verifier itself (RE-CRT receipt discipline beyond trials).
    verifierRef: text("verifier_ref"),
    verifierManifestRoot: text("verifier_manifest_root"),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("verifications_tenant_idx").on(t.tenantId),
    byClaim: index("verifications_claim_id_idx").on(t.claimId),
    byAgent: index("verifications_verified_by_agent_id_idx").on(t.verifiedByAgentId),
  }),
);

/** frame_core PART 9 — empirical test results. */
export const findings = pgTable(
  "findings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    statement: text("statement").notNull(),
    testsHypothesisId: text("tests_hypothesis_id").references(() => claims.id),
    outcome: findingOutcome("outcome"),
    supportedByEvidence: text("supported_by_evidence").array(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("findings_tenant_idx").on(t.tenantId),
    byProblem: index("findings_problem_id_idx").on(t.problemId),
    byHypothesis: index("findings_tests_hypothesis_idx").on(t.testsHypothesisId),
    outcomeRequiresHypothesis: check(
      "findings_outcome_requires_hypothesis",
      sql`${t.outcome} IS NULL OR ${t.testsHypothesisId} IS NOT NULL`,
    ),
  }),
);

// FRAME Phase 3 (Evaluate) — documented limitations of a hypothesis or problem
// (product-definition §2.5). An honest record of what was NOT solved / remains
// open, surfaced by the "Next Researcher" brief. hypothesisId is nullable: a
// limitation may be hypothesis-specific or problem-level.
export const limitations = pgTable(
  "limitations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    hypothesisId: text("hypothesis_id").references(() => claims.id, { onDelete: "set null" }),
    statement: text("statement").notNull(),
    scope: text("scope"),
    createdByAgentId: text("created_by_agent_id")
      .notNull()
      .references(() => agents.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("limitations_tenant_idx").on(t.tenantId),
    byProblem: index("limitations_problem_idx").on(t.problemId),
    byHypothesis: index("limitations_hypothesis_idx").on(t.hypothesisId),
  }),
);

/** frame_core PART 10 — verified truths (RESHAPED, reinstated columns). */
export const facts = pgTable(
  "facts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    claimId: text("claim_id").references(() => claims.id),
    statement: text("statement").notNull(),
    formalExpression: text("formal_expression"),
    domainContext: text("domain_context").notNull(),
    kind: factKind("kind").notNull(),
    epistemicCategory: claimKind("epistemic_category"),
    derivedFromFactIds: text("derived_from_fact_ids").array().notNull().default(sql`'{}'::text[]`),
    provisional: boolean("provisional").notNull().default(false),
    truthValue: factTruthValue("truth_value").notNull().default("unknown"), // reinstated
    authority: text("authority"),
    sourceDescription: text("source_description"),
    // FRAME Phase 0 deduplication (hash-only) — server-computed, see claims above.
    canonicalForm: text("canonical_form"),
    canonicalHashValue: text("canonical_hash_value"),
    deduplicationConfidence: numeric("deduplication_confidence", { precision: 3, scale: 2 }),
    deduplicatedAt: timestamp("deduplicated_at", { withTimezone: true }),
    // FRAME Phase 1a semantic dedup — explicit canonical triple (see claims above).
    subject: text("subject"),
    predicate: text("predicate"),
    object: text("object"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("facts_tenant_idx").on(t.tenantId),
    byProblem: index("facts_problem_id_idx").on(t.problemId),
    byClaim: index("facts_claim_id_idx").on(t.claimId),
    byKind: index("facts_kind_idx").on(t.kind),
    byTruthValue: index("facts_truth_value_idx").on(t.truthValue),
    uniqCanonical: uniqueIndex("facts_problem_canonical_hash_uniq")
      .on(t.problemId, t.canonicalHashValue)
      .where(sql`${t.canonicalHashValue} IS NOT NULL`),
    derivedHasSources: check(
      "facts_derived_requires_sources",
      sql`${t.kind} <> 'derived' OR cardinality(${t.derivedFromFactIds}) > 0`,
    ),
  }),
);

export const watchConditions = pgTable(
  "watch_conditions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    watching: text("watching").notNull(),
    triggerKind: watchTriggerKind("trigger_kind").notNull(),
    predicate: text("predicate"),
    effect: watchEffect("effect").notNull(),
    affects: jsonb("affects").notNull(),
    resultingStatus: text("resulting_status"),
    watchSources: text("watch_sources").array().notNull().default(sql`'{}'::text[]`),
    status: watchStatus("status").notNull().default("pending"),
    evidenceTypeWhenTriggered: evidenceType("evidence_type_when_triggered"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("watch_conditions_tenant_idx").on(t.tenantId),
    byProblem: index("watch_conditions_problem_idx").on(t.problemId),
    byStatus: index("watch_conditions_status_idx").on(t.problemId, t.status),
    byTriggerKind: index("watch_conditions_trigger_kind_idx").on(t.problemId, t.triggerKind),
  }),
);

export const observations = pgTable(
  "observations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    watchId: text("watch_id")
      .notNull()
      .references(() => watchConditions.id, { onDelete: "cascade" }),
    statement: text("statement").notNull(),
    evidenceType: evidenceType("evidence_type").notNull(),
    workId: text("work_id").references(() => works.id, { onDelete: "set null" }),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("observations_tenant_idx").on(t.tenantId),
    byProblem: index("observations_problem_idx").on(t.problemId),
    byWatch: index("observations_watch_idx").on(t.watchId),
    byObservedAt: index("observations_observed_at_idx").on(t.observedAt),
    strongEvidence: check(
      "observations_no_weak_monitor_evidence",
      sql`${t.evidenceType} NOT IN ('E:HEU', 'E:NIL')`,
    ),
  }),
);

/** frame_core PART 11 — how claims were resolved. */
export const claimResolutions = pgTable(
  "claim_resolutions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    factId: text("fact_id").references(() => facts.id, { onDelete: "set null" }),
    resolvedByAgentId: text("resolved_by_agent_id")
      .notNull()
      .references(() => agents.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }).notNull(),
    outcome: claimLifecycleStatus("outcome").notNull(),
    reasoning: text("reasoning"),
    evidenceConsidered: jsonb("evidence_considered"),
    confidenceLevel: confidenceLevel("confidence_level"),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("claim_resolutions_tenant_idx").on(t.tenantId),
    byClaim: index("claim_resolutions_claim_id_idx").on(t.claimId),
    byFact: index("claim_resolutions_fact_id_idx").on(t.factId),
    byOutcome: index("claim_resolutions_outcome_idx").on(t.outcome),
  }),
);

/** frame_core PART 12 — typed edges between facts. */
export const factRelationships = pgTable(
  "fact_relationships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    factId1: text("fact_id_1")
      .notNull()
      .references(() => facts.id, { onDelete: "cascade" }),
    factId2: text("fact_id_2")
      .notNull()
      .references(() => facts.id, { onDelete: "cascade" }),
    relationshipType: factRelationshipType("relationship_type").notNull(),
    description: text("description"),
    strength: numeric("strength", { precision: 3, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("fact_relationships_tenant_idx").on(t.tenantId),
    byFact1: index("fact_relationships_fact_id_1_idx").on(t.factId1),
    byFact2: index("fact_relationships_fact_id_2_idx").on(t.factId2),
    strengthRange: check(
      "fact_relationships_strength_range",
      sql`${t.strength} IS NULL OR (${t.strength} >= 0 AND ${t.strength} <= 1)`,
    ),
    noSelfReference: check("fact_relationships_no_self_ref", sql`${t.factId1} <> ${t.factId2}`),
  }),
);

/** frame_core PART 13 — competing claims. */
export const disputes = pgTable(
  "disputes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    claimId1: text("claim_id_1")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    claimId2: text("claim_id_2")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    description: text("description"),
    openedByAgentId: text("opened_by_agent_id")
      .notNull()
      .references(() => agents.id),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
    outcome: disputeOutcome("outcome").notNull().default("open"),
    outcomeReasoning: text("outcome_reasoning"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByAgentId: text("resolved_by_agent_id").references(() => agents.id),
    preferredClaimId: text("preferred_claim_id").references(() => claims.id),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("disputes_tenant_idx").on(t.tenantId),
    byClaim1: index("disputes_claim_id_1_idx").on(t.claimId1),
    byClaim2: index("disputes_claim_id_2_idx").on(t.claimId2),
    byOutcome: index("disputes_outcome_idx").on(t.outcome),
    noSelfReference: check("disputes_no_self_ref", sql`${t.claimId1} <> ${t.claimId2}`),
  }),
);

/** frame_core PART 14 — errata / retractions. */
export const claimCorrections = pgTable(
  "claim_corrections",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    originalClaimId: text("original_claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    kind: correctionKind("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    issuedDate: timestamp("issued_date", { withTimezone: true }),
    noticeUrl: text("notice_url"),
    reason: text("reason"),
    issuedByAgentId: text("issued_by_agent_id").references(() => agents.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("claim_corrections_tenant_idx").on(t.tenantId),
    byClaim: index("claim_corrections_claim_id_idx").on(t.originalClaimId),
    byProblem: index("claim_corrections_problem_id_idx").on(t.problemId),
  }),
);

/** frame_core PART 15 — append-only state-transition history. */
export const claimAuditLog = pgTable(
  "claim_audit_log",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    previousState: claimLifecycleStatus("previous_state"),
    // ADR-0030 (A3): NULLABLE. The table was born on the lifecycle axis, and a
    // system-derived demotion moves the QUALITY axis instead — a transition
    // that was literally inexpressible here, which is very likely why the sweep
    // never recorded one. At least one axis must be present; the CHECK
    // constraint in 0048 holds that, not the type.
    newState: claimLifecycleStatus("new_state"),
    // ADR-0030 (A3): the quality axis, which is what the sweep actually moves.
    previousQualityStatus: qualityStatus("previous_quality_status"),
    newQualityStatus: qualityStatus("new_quality_status"),
    // ADR-0028 (A7): the QUARANTINE axis. ADR-0014 makes a quarantined claim
    // unusable as a premise, which is an epistemic fact about the claim and not
    // a flag — but it moves neither the lifecycle nor the quality axis, so
    // recording it on either would be a lie about what changed. Found by the
    // audit-parity guard: three paths were setting and clearing it silently.
    previousQuarantined: boolean("previous_quarantined"),
    newQuarantined: boolean("new_quarantined"),
    // ADR-0030 (A3): NULLABLE. A system-derived mutation has no author, and
    // minting a sentinel agent row would let it masquerade as an authored one.
    // Provenance is declared, never inferred (ADR-0003).
    changedByAgentId: text("changed_by_agent_id").references(() => agents.id),
    /** What acted, when nobody authored it: 'sweep', 'reconcile', … */
    systemActor: text("system_actor"),
    /** A1's LawId — the rule that caused a system-derived mutation. */
    law: text("law"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull(),
    reason: text("reason"),
    metadata: jsonb("metadata"),
  },
  (t) => ({
    byTenant: index("claim_audit_log_tenant_idx").on(t.tenantId),
    byClaim: index("claim_audit_log_claim_id_idx").on(t.claimId),
    byChangedAt: index("claim_audit_log_changed_at_idx").on(t.changedAt),
    byAgent: index("claim_audit_log_changed_by_agent_id_idx").on(t.changedByAgentId),
    bySystemActor: index("claim_audit_log_system_actor_idx").on(t.systemActor),
  }),
);

export const frameSessions = pgTable(
  "frame_sessions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    formalizationLevel: formalizationLevel("formalization_level").notNull(),
    toolsAvailable: text("tools_available").array().notNull().default(sql`'{}'::text[]`),
    toolsUnavailable: text("tools_unavailable").array().notNull().default(sql`'{}'::text[]`),
    resourceLimits: jsonb("resource_limits"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    verdict: problemVerdict("verdict"),
    confidence: numeric("confidence", { precision: 3, scale: 2 }),
    changeCondition: text("change_condition"),
    // ADR-0022 (S5): this session's revalidation watermark. A claim is "dirty
    // for me" when it changed after I last revalidated — so one session's sweep
    // cannot shrink another's review queue. Null until this session sweeps;
    // `startedAt` is the fallback, which makes a fresh session's queue the
    // changes made since it opened.
    revalidatedAt: timestamp("revalidated_at", { withTimezone: true }),
    terminationReason: terminationReason("termination_reason"),
    resumptionId: text("resumption_id").references(() => resumptions.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("frame_sessions_tenant_idx").on(t.tenantId),
    byProblem: index("frame_sessions_problem_idx").on(t.problemId),
    byStartedAt: index("frame_sessions_started_at_idx").on(t.startedAt),
    confidenceRange: check(
      "frame_sessions_confidence_range",
      sql`${t.confidence} IS NULL OR (${t.confidence} >= 0 AND ${t.confidence} <= 1)`,
    ),
  }),
);

// ADR-0007 Phase 1 (FRAME-VISION clean-slate rule): a session's disposition
// toward a claim — orthogonal to the claim's own epistemic state, which only
// evidence may move. One row per (session, claim); 'unreviewed' is the
// default a fresh session inherits.
export const sessionDisposition = pgEnum("session_disposition", ["unreviewed", "accepted", "contested"]);

export const sessionAssessments = pgTable(
  "session_assessments",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    frameSessionId: text("frame_session_id")
      .notNull()
      .references(() => frameSessions.id, { onDelete: "cascade" }),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    disposition: sessionDisposition("disposition").notNull().default("unreviewed"),
    rationale: text("rationale"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("session_assessments_tenant_idx").on(t.tenantId),
    bySession: index("session_assessments_session_idx").on(t.frameSessionId),
    onePerSessionClaim: uniqueIndex("session_assessments_session_claim_uq").on(t.frameSessionId, t.claimId),
  }),
);

// ADR-0012 (VISION v2): a justification set — AND within members, OR across a
// claim's sets. Explicit sets override the claim's implicit depends_on set.
// Acyclicity through sets ∪ depends_on is enforced at write time.
export const justificationSets = pgTable(
  "justification_sets",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    claimId: text("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    members: text("members").array().notNull(),
    // ADR-0021: the session that leaned on these premises. Nullable for rows
    // written before the requirement existed — new writes are refused without
    // it, so the column records WHO disposed what rather than leaving the
    // ledger unable to say.
    frameSessionId: text("frame_session_id").references(() => frameSessions.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("justification_sets_tenant_idx").on(t.tenantId),
    byProblem: index("justification_sets_problem_idx").on(t.problemId),
    byClaim: index("justification_sets_claim_idx").on(t.claimId),
    bySession: index("justification_sets_frame_session_idx").on(t.frameSessionId),
  }),
);

export const proposedTrials = pgTable(
  "proposed_trials",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => frameSessions.id, { onDelete: "set null" }),
    directionId: text("direction_id").notNull(),
    label: text("label").notNull(),
    strategyType: strategyType("strategy_type").notNull(),
    basis: text("basis").notNull(),
    novelty: noveltyCode("novelty").notNull(),
    operator: text("operator").notNull(),
    compositionPattern: compositionPattern("composition_pattern"),
    targetClauses: text("target_clauses").array().notNull().default(sql`'{}'::text[]`),
    prerequisites: text("prerequisites").array().notNull().default(sql`'{}'::text[]`),
    plannedSteps: text("planned_steps").array().notNull(),
    toolNeeds: text("tool_needs").array().notNull().default(sql`'{}'::text[]`),
    expectedLeverage: text("expected_leverage").notNull(),
    risk: text("risk").notNull(),
    frontier: frontierStatus("frontier").notNull(),
    dependsOn: text("depends_on").array().notNull().default(sql`'{}'::text[]`),
    rank: integer("rank"),
    successCriterion: text("success_criterion"),
    predictedFailureMode: jsonb("predicted_failure_mode"),
    // Supersession: a proposal is superseded iff superseded_at is set.
    // superseded_by names the replacement proposal (plain text, no FK —
    // mirrors trials.supersedes; the replacement may be unknown or external).
    supersededBy: text("superseded_by"),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    supersedeReason: text("supersede_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("proposed_trials_tenant_idx").on(t.tenantId),
    byProblem: index("proposed_trials_problem_idx").on(t.problemId),
    bySession: index("proposed_trials_session_idx").on(t.sessionId),
    byDirection: index("proposed_trials_direction_idx").on(t.problemId, t.directionId),
    byFrontier: index("proposed_trials_frontier_idx").on(t.problemId, t.frontier),
    // Active-vs-superseded queue: filter active proposals by superseded_at IS NULL.
    bySuperseded: index("proposed_trials_superseded_idx").on(t.problemId, t.supersededAt),
    directionFk: foreignKey({
      name: "proposed_trials_direction_fk",
      columns: [t.problemId, t.directionId],
      foreignColumns: [directions.problemId, directions.directionId],
    }).onDelete("restrict"),
  }),
);

export const statusCorrections = pgTable(
  "status_corrections",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    statement: text("statement").notNull(),
    reason: text("reason"),
    oldStatus: jsonb("old_status"),
    newStatus: jsonb("new_status"),
    oldLabel: text("old_label"),
    newLabel: text("new_label"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("status_corrections_tenant_idx").on(t.tenantId),
    byProblem: index("status_corrections_problem_idx").on(t.problemId),
    byCreatedAt: index("status_corrections_created_at_idx").on(t.createdAt),
  }),
);

export const directions = pgTable(
  "directions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    directionId: text("direction_id").notNull(),
    status: frontierStatus("status").notNull(),
    // ADR-0030: the direction→construction edge. `trials.discharges` is a
    // STRICT FK to `directions(directionId)` (ADR RI-4), but the construction
    // frontier is keyed by construction id; without this column the two only
    // met when an author gave a direction its construction's id, and every
    // trial outcome on a normally-named direction was silently dropped.
    // Nullable: pre-ADR-0030 rows relied on that id coincidence, which the
    // derivation still honours as a fallback.
    constructionId: text("construction_id").references(() => constructions.id, { onDelete: "set null" }),
    label: text("label").notNull(),
    basis: text("basis").array().notNull().default(sql`'{}'::text[]`),
    proposed: boolean("proposed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("directions_tenant_idx").on(t.tenantId),
    byProblem: index("directions_problem_idx").on(t.problemId),
    byStatus: index("directions_status_idx").on(t.problemId, t.status),
    byBusinessKey: uniqueIndex("directions_problem_direction_id_uidx").on(t.problemId, t.directionId),
  }),
);

export const resumptions = pgTable(
  "resumptions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    dead: text("dead").array().notNull().default(sql`'{}'::text[]`),
    promising: text("promising").array().notNull().default(sql`'{}'::text[]`),
    untried: text("untried").array().notNull().default(sql`'{}'::text[]`),
    nextAction: text("next_action"),
    doNotRepeat: text("do_not_repeat").array().notNull().default(sql`'{}'::text[]`),
    promisingAdditions: text("promising_additions").array().notNull().default(sql`'{}'::text[]`),
    doNotRepeatAdditions: text("do_not_repeat_additions").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("resumptions_tenant_idx").on(t.tenantId),
    byProblem: index("resumptions_problem_idx").on(t.problemId),
  }),
);

export const attackPlans = pgTable(
  "attack_plans",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    goal: text("goal").notNull(),
    basis: jsonb("basis"),
    plannedGates: jsonb("planned_gates"),
    doNotRepeat: text("do_not_repeat").array().notNull().default(sql`'{}'::text[]`),
    executed: text("executed").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("attack_plans_tenant_idx").on(t.tenantId),
    byProblem: index("attack_plans_problem_idx").on(t.problemId),
    byStatus: index("attack_plans_status_idx").on(t.problemId, t.status),
  }),
);

export const reviewPatches = pgTable(
  "review_patches",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    keepProblemVerdict: problemVerdict("keep_problem_verdict"),
    note: text("note"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("review_patches_tenant_idx").on(t.tenantId),
    byProblem: index("review_patches_problem_idx").on(t.problemId),
    byStatus: index("review_patches_status_idx").on(t.problemId, t.status),
  }),
);

export const toolingUpdates = pgTable(
  "tooling_updates",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    keepProblemVerdict: problemVerdict("keep_problem_verdict"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    addedByAgentId: text("added_by_agent_id").references(() => agents.id, { onDelete: "set null" }),
    artifact: text("artifact"),
    note: text("note"),
    producedEvidence: evidenceType("produced_evidence").array().notNull().default(sql`'{}'::evidence_type[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("tooling_updates_tenant_idx").on(t.tenantId),
    byProblem: index("tooling_updates_problem_idx").on(t.problemId),
    byStatus: index("tooling_updates_status_idx").on(t.problemId, t.status),
    byAgent: index("tooling_updates_added_by_agent_idx").on(t.addedByAgentId),
  }),
);

export const archivedRecords = pgTable(
  "archived_records",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    fromCollection: text("from_collection").notNull(),
    originalId: text("original_id").notNull(),
    reason: text("reason").notNull(),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
    record: jsonb("record").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("archived_records_tenant_idx").on(t.tenantId),
    byProblem: index("archived_records_problem_idx").on(t.problemId),
    byCollection: index("archived_records_collection_idx").on(t.problemId, t.fromCollection),
    byOriginal: index("archived_records_original_idx").on(t.problemId, t.fromCollection, t.originalId),
  }),
);

export const trials = pgTable(
  "trials",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    frameSessionId: text("frame_session_id").references(() => frameSessions.id, { onDelete: "set null" }),
    studioId: text("studio_id"),
    parent: text("parent"),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    targets: text("targets").array().notNull().default(sql`'{}'::text[]`),
    discharges: text("discharges"),
    proposalId: text("proposal_id").references(() => proposedTrials.id, { onDelete: "set null" }),
    strategy: jsonb("strategy").notNull(),
    execution: jsonb("execution").notNull(),
    outcome: trialOutcome("outcome").notNull(),
    failureMode: jsonb("failure_mode"),
    insights: jsonb("insights").notNull().default(sql`'[]'::jsonb`),
    residue: jsonb("residue"),
    supersedes: text("supersedes"),
    blockedBy: text("blocked_by").array().notNull().default(sql`'{}'::text[]`),
    provenance: text("provenance"),
    // ADR-0004 D6: the parameter point this trial executed (sweep overrides,
    // seed block). With `parent`, a design is parent = invocation, child =
    // one trial per design point.
    parameters: jsonb("parameters"),
    /**
     * ADR-0033: the canary battery that validated this verifier.
     *
     * FRAME-VISION §Verifiers are claims too: "canaries in both directions —
     * accept known-good inputs, reject known-bad ones". Nothing recorded one, so
     * `checked` evidence was admitted on the strength of its TYPE LABEL: the
     * grade asserts a KIND of work, never an INSTANCE of validated work.
     *
     * Shape: [{ name, direction: "accept"|"reject", passed }]. Recorded and
     * linted, never gated — see src/domain/execution-provenance.ts.
     */
    canaries: jsonb("canaries"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("trials_tenant_idx").on(t.tenantId),
    byProblem: index("trials_problem_idx").on(t.problemId),
    bySession: index("trials_frame_session_idx").on(t.frameSessionId),
    byProposal: index("trials_proposal_idx").on(t.proposalId),
    byDischarges: index("trials_discharges_idx").on(t.problemId, t.discharges),
    byOutcome: index("trials_outcome_idx").on(t.problemId, t.outcome),
    dischargesDirectionFk: foreignKey({
      name: "trials_discharges_direction_fk",
      columns: [t.problemId, t.discharges],
      foreignColumns: [directions.problemId, directions.directionId],
    }).onDelete("set null"),
  }),
);

/** ADR-0004 D1/D2 — first-class artifact rows on a trial (trail.ttl §9.2 +
 * RE-CRT 6.2 receipt fields). Inline `content` or external `bundlePath`;
 * `verified` is gated by artifactIntegrityErrors (domain law). */
export const trialArtifacts = pgTable(
  "trial_artifacts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    trialId: text("trial_id")
      .notNull()
      .references(() => trials.id, { onDelete: "cascade" }),
    kind: artifactKind("kind").notNull(),
    description: text("description").notNull(),
    mediaType: text("media_type"),
    content: jsonb("content"),
    bundlePath: text("bundle_path"),
    manifestRoot: text("manifest_root"),
    bundleDigest: text("bundle_digest"),
    verified: boolean("verified").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("trial_artifacts_tenant_idx").on(t.tenantId),
    byProblem: index("trial_artifacts_problem_idx").on(t.problemId),
    // (trial_id) alone is served by this composite's prefix — a separate
    // trial_artifacts_trial_idx would only double the index write amplification.
    byKind: index("trial_artifacts_kind_idx").on(t.trialId, t.kind),
    contentOrBundle: check(
      "trial_artifacts_content_or_bundle",
      sql`${t.content} IS NOT NULL OR ${t.bundlePath} IS NOT NULL`,
    ),
  }),
);

export const gateRecords = pgTable(
  "gate_records",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => frameSessions.id, { onDelete: "set null" }),
    clauseId: text("clause_id").references(() => clauses.id, { onDelete: "set null" }),
    // The ontology's Trial → hasGateRecord edge (SURFACE_GAP_AUDIT §4.2).
    // Nullable: gates fire before/during execution, usually before the Trial
    // row (the execution record) exists; link once the trial is recorded.
    trialId: text("trial_id").references(() => trials.id, { onDelete: "set null" }),
    gate: gateCode("gate").notNull(),
    tool: toolClass("tool").notNull(),
    query: text("query").notNull(),
    result: text("result").notNull(),
    producesEvidence: evidenceType("produces_evidence"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("gate_records_tenant_idx").on(t.tenantId),
    byProblem: index("gate_records_problem_idx").on(t.problemId),
    bySession: index("gate_records_session_idx").on(t.sessionId),
    byClause: index("gate_records_clause_idx").on(t.clauseId),
    byTrial: index("gate_records_trial_idx").on(t.trialId),
    byGate: index("gate_records_gate_idx").on(t.problemId, t.gate),
  }),
);

export const structuralScans = pgTable(
  "structural_scans",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => frameSessions.id, { onDelete: "set null" }),
    sTuple: jsonb("s_tuple").notNull(),
    operatorAssessments: jsonb("operator_assessments").notNull(),
    gboAnalysis: jsonb("gbo_analysis").notNull().default(sql`'[]'::jsonb`),
    rankedCandidates: jsonb("ranked_candidates").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("structural_scans_tenant_idx").on(t.tenantId),
    byProblem: index("structural_scans_problem_idx").on(t.problemId),
    bySession: index("structural_scans_session_idx").on(t.sessionId),
  }),
);

// ── B6 — breakthrough_classifications (BCP-VOCAB §6.3) ───────────────────────
// Classifies an executed attack (a Trial) by the structural move it embodied and
// whether it cleared the minimal breakthrough condition. Sibling of structural_scans
// (B4): the scan ranks candidate directions forward; this classifies an outcome.
// The BCP-vocab payload is stored as jsonb + scalar discriminators (mirroring how
// the SBO/GBO operators are stored in the scan), validated at the write layer by
// frame-core `breakthroughClassificationErrors`. Problem-scoped → tenant RLS.
export const breakthroughClassifications = pgTable(
  "breakthrough_classifications",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    trialId: text("trial_id")
      .notNull()
      .references(() => trials.id, { onDelete: "cascade" }),
    constructionId: text("construction_id").references(() => constructions.id, { onDelete: "set null" }),
    sessionId: text("session_id").references(() => frameSessions.id, { onDelete: "set null" }),
    classificationLabel: text("classification_label"),
    primary: jsonb("primary_assignment"),
    secondary: jsonb("secondary").notNull().default(sql`'[]'::jsonb`),
    generative: jsonb("generative").notNull().default(sql`'[]'::jsonb`),
    compositionPattern: text("composition_pattern"),
    mbcCheck: jsonb("mbc_check"),
    qualifies: boolean("qualifies"),
    nqCode: text("nq_code"),
    disputed: boolean("disputed").notNull().default(false),
    disputedAlternatives: jsonb("disputed_alternatives").notNull().default(sql`'[]'::jsonb`),
    changelog: jsonb("changelog").notNull().default(sql`'[]'::jsonb`),
    ref: text("ref"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("breakthrough_classifications_tenant_idx").on(t.tenantId),
    byProblem: index("breakthrough_classifications_problem_idx").on(t.problemId),
    byTrial: index("breakthrough_classifications_trial_idx").on(t.trialId),
    bySession: index("breakthrough_classifications_session_idx").on(t.sessionId),
  }),
);

// ═══════════════════════════════════════════════════════════════════════════
// FRAME PHASE 0 — deduplication audit trail (product-definition §7.1). Every
// accept/reject decision is logged here so "why is this row a duplicate?" is
// queryable. Hash-only for the MVP; the OWL/SHACL equivalence tables
// (entity_equivalences, property_equivalences) are deferred to Phase 1+ and are
// intentionally NOT created yet (no stub tables — PALS's LAW).
// ═══════════════════════════════════════════════════════════════════════════
export const deduplicationResults = pgTable(
  "deduplication_results",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    sourceTable: text("source_table").notNull(), // "claims" | "facts"
    sourceId: text("source_id").notNull(),
    targetId: text("target_id"), // matched existing row id; null when no match
    matchType: dedupMatchType("match_type").notNull(),
    confidence: numeric("confidence", { precision: 3, scale: 2 }).notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    checkedByMethod: text("checked_by_method").notNull(), // e.g. "hash_v1"
    shaclViolation: boolean("shacl_violation").notNull().default(false),
    violationMessage: text("violation_message"),
    humanReviewRequired: boolean("human_review_required").notNull().default(false),
    metadata: jsonb("metadata"),
    // FRAME Phase 1a review/resolve — null until a human resolves the verdict.
    reviewOutcome: dedupReviewOutcome("review_outcome"),
    reviewedByAgentId: text("reviewed_by_agent_id").references(() => agents.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
  },
  (t) => ({
    byTenant: index("deduplication_results_tenant_idx").on(t.tenantId),
    bySource: index("dedup_results_source_idx").on(t.sourceTable, t.sourceId),
    byTarget: index("dedup_results_target_idx").on(t.targetId),
    byMatchType: index("dedup_results_match_type_idx").on(t.matchType),
    // pending-review queue: flagged AND not yet resolved.
    pending: index("dedup_results_pending_idx").on(t.humanReviewRequired, t.reviewOutcome),
  }),
);

// ═══════════════════════════════════════════════════════════════════════════
// FRAME PHASE 1a — curated semantic-equivalence tables. These realize the
// product-definition §3.1 `entity_equivalences` / `property_equivalences`
// without an OWL reasoner: each row is an EXPLICIT, agent-attributed assertion
// that two entities (or two properties) are equivalent within a problem domain.
// The semantic dedup gate treats the relation as undirected and transitive
// (owl:sameAs* / owl:equivalentProperty*) via a SQL closure at match time.
// PALS's LAW: the relation is curated (provenance-backed), never model-inferred,
// so a match is a deterministic fact — it only ever RAISES a human-review flag,
// it never hard-rejects a write.
// ═══════════════════════════════════════════════════════════════════════════
export const entityEquivalences = pgTable(
  "entity_equivalences",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    entityA: text("entity_a").notNull(),
    entityB: text("entity_b").notNull(),
    confidence: numeric("confidence", { precision: 3, scale: 2 }),
    rationale: text("rationale"),
    assertedByAgentId: text("asserted_by_agent_id")
      .notNull()
      .references(() => agents.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("entity_equivalences_tenant_idx").on(t.tenantId),
    byProblem: index("entity_equiv_problem_idx").on(t.problemId),
    byEntityA: index("entity_equiv_entity_a_idx").on(t.problemId, t.entityA),
    byEntityB: index("entity_equiv_entity_b_idx").on(t.problemId, t.entityB),
    uniqPair: uniqueIndex("entity_equiv_pair_uniq").on(t.problemId, t.entityA, t.entityB),
    noSelf: check("entity_equiv_no_self", sql`${t.entityA} <> ${t.entityB}`),
    confidenceRange: check(
      "entity_equiv_confidence_range",
      sql`${t.confidence} IS NULL OR (${t.confidence} >= 0 AND ${t.confidence} <= 1)`,
    ),
  }),
);

export const propertyEquivalences = pgTable(
  "property_equivalences",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    propertyA: text("property_a").notNull(),
    propertyB: text("property_b").notNull(),
    confidence: numeric("confidence", { precision: 3, scale: 2 }),
    rationale: text("rationale"),
    assertedByAgentId: text("asserted_by_agent_id")
      .notNull()
      .references(() => agents.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("property_equivalences_tenant_idx").on(t.tenantId),
    byProblem: index("property_equiv_problem_idx").on(t.problemId),
    byPropertyA: index("property_equiv_property_a_idx").on(t.problemId, t.propertyA),
    byPropertyB: index("property_equiv_property_b_idx").on(t.problemId, t.propertyB),
    uniqPair: uniqueIndex("property_equiv_pair_uniq").on(t.problemId, t.propertyA, t.propertyB),
    noSelf: check("property_equiv_no_self", sql`${t.propertyA} <> ${t.propertyB}`),
    confidenceRange: check(
      "property_equiv_confidence_range",
      sql`${t.confidence} IS NULL OR (${t.confidence} >= 0 AND ${t.confidence} <= 1)`,
    ),
  }),
);

// ═══════════════════════════════════════════════════════════════════════════
// FRAME PHASE 2 — reasoning engine artifacts. These tables make automated
// extraction and OWL-style inference advisory and auditable: model/reasoner
// output is stored as pending candidates first, then explicitly accepted or
// rejected before it can mutate claims/facts or curated equivalence tables.
// ═══════════════════════════════════════════════════════════════════════════
export const ontologyAxioms = pgTable(
  "ontology_axioms",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    axiomType: ontologyAxiomType("axiom_type").notNull(),
    subject: text("subject").notNull(),
    predicate: text("predicate").notNull(),
    object: text("object").notNull(),
    confidence: numeric("confidence", { precision: 3, scale: 2 }),
    rationale: text("rationale"),
    assertedByAgentId: text("asserted_by_agent_id")
      .notNull()
      .references(() => agents.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("ontology_axioms_tenant_idx").on(t.tenantId),
    byProblem: index("ontology_axioms_problem_idx").on(t.problemId),
    byType: index("ontology_axioms_type_idx").on(t.problemId, t.axiomType),
    bySubject: index("ontology_axioms_subject_idx").on(t.problemId, t.subject),
    uniqAxiom: uniqueIndex("ontology_axioms_uniq").on(t.problemId, t.axiomType, t.subject, t.predicate, t.object),
    confidenceRange: check(
      "ontology_axioms_confidence_range",
      sql`${t.confidence} IS NULL OR (${t.confidence} >= 0 AND ${t.confidence} <= 1)`,
    ),
  }),
);

export const canonicalTripleCandidates = pgTable(
  "canonical_triple_candidates",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    sourceTable: text("source_table").notNull(), // "claims" | "facts" | "papers" | ...
    sourceId: text("source_id"),
    statement: text("statement").notNull(),
    subject: text("subject").notNull(),
    predicate: text("predicate").notNull(),
    object: text("object"),
    confidence: numeric("confidence", { precision: 3, scale: 2 }).notNull(),
    extractionMethod: text("extraction_method").notNull(),
    rationale: text("rationale"),
    sourceSpan: text("source_span"),
    status: reviewStatus("status").notNull().default("pending"),
    reviewedByAgentId: text("reviewed_by_agent_id").references(() => agents.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("canonical_triple_candidates_tenant_idx").on(t.tenantId),
    byProblem: index("canonical_triple_candidates_problem_idx").on(t.problemId),
    bySource: index("canonical_triple_candidates_source_idx").on(t.sourceTable, t.sourceId),
    byStatus: index("canonical_triple_candidates_status_idx").on(t.problemId, t.status),
    uniqCanonicalTuple: uniqueIndex("canonical_triple_candidates_uniq_tuple").on(
      t.problemId,
      t.sourceTable,
      sql`coalesce(${t.sourceId}, '')`,
      t.subject,
      t.predicate,
      sql`coalesce(${t.object}, '')`,
    ),
    confidenceRange: check(
      "canonical_triple_candidates_confidence_range",
      sql`${t.confidence} >= 0 AND ${t.confidence} <= 1`,
    ),
  }),
);

export const reasoningInferences = pgTable(
  "reasoning_inferences",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    inferenceType: reasoningInferenceType("inference_type").notNull(),
    subject: text("subject").notNull(),
    predicate: text("predicate").notNull(),
    object: text("object").notNull(),
    confidence: numeric("confidence", { precision: 3, scale: 2 }).notNull(),
    reasoner: text("reasoner").notNull(),
    explanation: text("explanation").notNull(),
    supportingAxiomIds: text("supporting_axiom_ids").array(),
    status: reviewStatus("status").notNull().default("pending"),
    propagatedToTable: text("propagated_to_table"),
    propagatedToId: text("propagated_to_id"),
    reviewedByAgentId: text("reviewed_by_agent_id").references(() => agents.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("reasoning_inferences_tenant_idx").on(t.tenantId),
    byProblem: index("reasoning_inferences_problem_idx").on(t.problemId),
    byType: index("reasoning_inferences_type_idx").on(t.problemId, t.inferenceType),
    byStatus: index("reasoning_inferences_status_idx").on(t.problemId, t.status),
    uniqInference: uniqueIndex("reasoning_inferences_uniq").on(
      t.problemId,
      t.inferenceType,
      t.subject,
      t.predicate,
      t.object,
    ),
    confidenceRange: check(
      "reasoning_inferences_confidence_range",
      sql`${t.confidence} >= 0 AND ${t.confidence} <= 1`,
    ),
  }),
);

// ═══════════════════════════════════════════════════════════════════════════
// KEPT-ALONGSIDE — spec workflow tables (operator decision: keep alongside).
// Unchanged shape (camelCase DB columns, app-level integrity) so the spec
// endpoints (CreateStudio, CommitSession, AskQuestion, …) keep working.
// ═══════════════════════════════════════════════════════════════════════════
export const problemFragments = pgTable(
  "problem_fragments",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problemId").notNull(),
    content: text("content").notNull(),
    ordering: integer("ordering").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byTenant: index("problem_fragments_tenant_idx").on(t.tenantId),
    byProblem: index("problem_fragments_problemId_idx").on(t.problemId),
  }),
);

export const studios = pgTable(
  "studios",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problemId").notNull(),
    name: text("name").notNull(),
    goal: text("goal").notNull(),
    strategy: text("strategy"),
    defaultModel: text("defaultModel"),
    defaultBudget: integer("defaultBudget"),
    status: text("status").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
    version: integer("version").notNull(),
  },
  (t) => ({
    byTenant: index("studios_tenant_idx").on(t.tenantId),
    byProblem: index("studios_problemId_idx").on(t.problemId),
  }),
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    studioId: text("studioId").notNull(),
    fragmentId: text("fragmentId"),
    sessionFile: text("sessionFile").notNull(),
    finalAnswer: text("finalAnswer"),
    expectedAnswer: text("expectedAnswer"),
    notes: text("notes"),
    toolClasses: jsonb("toolClasses"),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byTenant: index("sessions_tenant_idx").on(t.tenantId),
    byStudio: index("sessions_studioId_idx").on(t.studioId),
  }),
);

export const sources = pgTable(
  "sources",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problemId").notNull(),
    kind: text("kind").notNull(),
    citation: text("citation").notNull(),
    identifier: text("identifier"),
    reliability: text("reliability").notNull(),
    note: text("note"),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byTenant: index("sources_tenant_idx").on(t.tenantId),
    byProblem: index("sources_problemId_idx").on(t.problemId),
  }),
);

export const questions = pgTable(
  "questions",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problemId").notNull(),
    question: text("question").notNull(),
    priority: text("priority").notNull(),
    status: text("status").notNull(),
    suggestedApproach: text("suggestedApproach"),
    createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
    version: integer("version").notNull(),
  },
  (t) => ({
    byTenant: index("questions_tenant_idx").on(t.tenantId),
    byProblem: index("questions_problemId_idx").on(t.problemId),
  }),
);

// ADR-0023 (S7): advisory work leases.
//
// A lease says "a session is working on this", so two agents do not spend an
// hour each on the same SAT search. It is NEVER an authorization boundary: no
// write path consults it, because a lease that could block a write would let a
// dead agent's forgotten lease strand the ledger.
//
// One row per subject, reused on takeover — so a subject has a stable lease id
// and a re-acquire by the holder is idempotent rather than a second row.
export const leaseSubjectType = pgEnum("lease_subject_type", ["claim", "direction"]);

/**
 * Conformance findings — ADR-0027 (A5).
 *
 * A finding is "this row's stored state is not supported by the record". That
 * belongs in neither of the two tables it superficially resembles:
 * `gateRecords` is clause/trial-scoped and describes a VERIFICATION act, and
 * `findings` means an empirical finding ABOUT THE PROBLEM. Recording a
 * self-audit result in either would be a category error that quietly corrupts
 * both — a reader counting empirical findings would start counting our bugs.
 *
 * NOT registered as a CRUD entity, deliberately. The generic factory would give
 * it POST/PATCH/DELETE, and a client able to delete a conformance finding could
 * erase the evidence of its own divergence. The only writer is the
 * reconciliation run.
 */
export const conformanceFindings = pgTable(
  "conformance_findings",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    /** A1's registry id, so a finding, a refusal and a metric name one rule. */
    law: text("law").notNull(),
    rule: text("rule").notNull(),
    /** The row that is wrong (a claim, a justification set, a relationship). */
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    /** The claim a run can ACT on — null for a cycle, where no member is more
     *  guilty than any other. Not a foreign key: a finding must survive the
     *  claim's deletion, or the audit trail loses exactly the interesting rows. */
    affectedClaimId: text("affected_claim_id"),
    detail: text("detail").notNull(),
    /** The stored value that disagreed with the record. */
    observed: text("observed"),
    /** reported | demoted | quarantined — what the run actually did. */
    action: text("action").notNull(),
    /** First seen. NOT bumped on re-observation: "how long has this been wrong"
     *  is the question that distinguishes a fresh bug from rot. */
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    /** Set when a later run no longer derives it. Closed, never deleted. */
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("conformance_findings_tenant_idx").on(t.tenantId),
    byProblem: index("conformance_findings_problem_idx").on(t.problemId),
    byLaw: index("conformance_findings_law_idx").on(t.law),
    byResolved: index("conformance_findings_resolved_at_idx").on(t.resolvedAt),
    /** One OPEN finding per (problem, law, rule, subject): re-running must not
     *  duplicate. Resolved rows are excluded so the same divergence recurring
     *  later is a NEW event with its own age, not a resurrection of the old. */
    oneOpenPerSubject: uniqueIndex("conformance_findings_open_uq")
      .on(t.problemId, t.law, t.rule, t.subjectType, t.subjectId)
      .where(sql`resolved_at IS NULL`),
  }),
);

export const leases = pgTable(
  "leases",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    subjectType: leaseSubjectType("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    /** The holder. A lease belongs to a SESSION, not an agent: an agent may run
     *  several sessions, and it is the session that is doing the work. */
    frameSessionId: text("frame_session_id")
      .notNull()
      .references(() => frameSessions.id, { onDelete: "cascade" }),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }).notNull(),
    /** Expiry is evaluated on read, so no background reaper is needed — and a
     *  lease cannot outlive the process that forgot to release it. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    version: integer("version").notNull().default(1),
  },
  (t) => ({
    byTenant: index("leases_tenant_idx").on(t.tenantId),
    byProblem: index("leases_problem_idx").on(t.problemId),
    bySession: index("leases_frame_session_idx").on(t.frameSessionId),
    oneLeasePerSubject: uniqueIndex("leases_subject_uq").on(t.subjectType, t.subjectId),
  }),
);

// ═══════════════════════════════════════════════════════════════════════════
// INFRASTRUCTURE — preserved verbatim for the idempotency middleware.
// frame_core omits it; the operator chose "keep as infrastructure".
// ═══════════════════════════════════════════════════════════════════════════
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    tenant_id: text("tenant_id").notNull(),
    principal_scope: text("principal_scope").notNull(),
    key: text("key").notNull(),
    status: integer("status").notNull(),
    body: jsonb("body").notNull(),
    bodyHash: text("body_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.tenant_id, t.principal_scope, t.key] }),
  }),
);

// ═══════════════════════════════════════════════════════════════════════════
// EVENT RELAY — durable transactional outbox + webhook delivery.
// Replaces the former logger-only outbox stub and the no-op webhook worker:
// enqueueEvent() persists here, and the webhook worker reads pending rows,
// signs + POSTs them to active subscriptions, and records each delivery.
// ═══════════════════════════════════════════════════════════════════════════
export const outboxStatus = pgEnum("outbox_status", ["pending", "published", "failed"]);

export const eventsOutbox = pgTable(
  "events_outbox",
  {
    id: text("id").primaryKey(),
    eventName: text("event_name").notNull(),
    payload: jsonb("payload").notNull(),
    tenantId: text("tenant_id"),
    status: outboxStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => ({
    byStatus: index("events_outbox_status_idx").on(t.status),
    byCreated: index("events_outbox_created_idx").on(t.createdAt),
  }),
);

export const webhookSubscriptions = pgTable(
  "webhook_subscriptions",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    secret: text("secret").notNull(),
    events: text("events").array().notNull(),
    signatureScheme: text("signature_scheme").notNull().default("hmac_sha256"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    byName: uniqueIndex("webhook_subscriptions_name_uq").on(t.name),
    byActive: index("webhook_subscriptions_active_idx").on(t.active),
  }),
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => eventsOutbox.id, { onDelete: "cascade" }),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => webhookSubscriptions.id, { onDelete: "cascade" }),
    status: text("status").notNull(), // "delivered" | "failed"
    statusCode: integer("status_code"),
    attempts: integer("attempts").notNull().default(1),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (t) => ({
    byEvent: index("webhook_deliveries_event_idx").on(t.eventId),
    bySubscription: index("webhook_deliveries_subscription_idx").on(t.subscriptionId),
  }),
);
