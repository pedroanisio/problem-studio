// src/application extension zone.
// Zod request schemas + entity registry for the frame_core domain, exposed
// as a uniform CRUD surface. Enum value sets are read directly from the Drizzle
// pgEnum objects (`.enumValues`) so the wire contract can never drift from the
// DB (Rule 15 / Rule 28).
//
// ARCHITECTURAL REQUIREMENT (PALS's LAW): LLM output is untrusted. Every field
// below is validated; the factory rejects anything these schemas do not accept.

import { z } from "zod";
import type { PgTableWithColumns } from "drizzle-orm/pg-core";

import {
  agents,
  agentStatus,
  agentType,
  archivedRecords,
  artifactKind,
  attackPlans,
  breakthroughClassifications,
  canonicalTripleCandidates,
  citationKind,
  citations,
  clauses,
  clauseStatus,
  clauseStatusUpdates,
  clauseType,
  claimCorrections,
  claimKind,
  claimLifecycleStatus,
  claimRelationships,
  claimRelationshipType,
  claimResolutions,
  claims,
  claimAuditLog,
  confidenceLevel,
  constructions,
  correctionKind,
  disputeOutcome,
  disputes,
  directions,
  entityEquivalences,
  evidence,
  evidenceKind,
  evidenceLifecycle,
  evidenceStrength,
  evidenceType,
  factKind,
  factRelationships,
  factRelationshipType,
  facts,
  factTruthValue,
  findingOutcome,
  findings,
  limitations,
  compositionPattern,
  formalModels,
  formalModelStatus,
  formalModelType,
  formalizationLevel,
  frameSessions,
  justificationSets,
  sessionAssessments,
  sessionDisposition,
  frontierStatus,
  gateCode,
  gateRecords,
  lifecyclePhase,
  nodeVerdict,
  noveltyCode,
  observations,
  obstructions,
  obstructionKind,
  obstructionSeverity,
  ontologyAxioms,
  ontologyAxiomType,
  peerReviewStatus,
  problemVerdict,
  problems,
  propertyEquivalences,
  provenanceSourceType,
  qualityStatus,
  reductions,
  reductionDirection,
  reasoningInferences,
  reasoningInferenceType,
  reviewStatus,
  quotations,
  proposedTrials,
  resumptions,
  reviewPatches,
  statusCorrections,
  structuralScans,
  strategyType,
  terminationReason,
  toolClass,
  toolingUpdates,
  trialArtifacts,
  trialOutcome,
  trials,
  verifications,
  watchConditions,
  watchEffect,
  watchStatus,
  watchTriggerKind,
  works,
  workKind,
} from "../../generated/db/schema.js";
import {
  ANY_OPERATORS,
  artifactIntegrityErrors,
  ASSIGNMENT_STATUSES,
  BREAKTHROUGH_OPERATORS,
  breakthroughClassificationErrors,
  CLASSIFICATION_LABELS,
  COMPOSITION_PATTERNS,
  NQ_CODES,
  S_LAYERS,
  trialHistoryErrors,
} from "../../domain/frame-core.js";
import type { ReferenceDescriptor } from "./references.js";
import { sourceLocatorSchema } from "../../domain/source-locator.js";

// ── Field builders ──────────────────────────────────────────────────────────
const enumOf = (e: { enumValues: readonly string[] }) =>
  z.enum(e.enumValues as [string, ...string[]]);
const reqText = z.string().min(1);
const optText = z.string().min(1).optional();
const longText = z.string();
/** numeric(3,2) in [0,1]; parsed as number, stored as PG numeric string. */
const score01 = z.coerce.number().min(0).max(1).transform((n) => n.toString());
const intOpt = z.coerce.number().int().optional();
const tsReq = z.coerce.date();
const tsOpt = z.coerce.date().optional();
const iso639 = z
  .string()
  .regex(/^[a-z]{2}$/, "must be a 2-letter ISO 639-1 code")
  .optional();
const jsonOpt = z.record(z.string(), z.unknown()).optional();
const strArrayOpt = z.array(z.string()).optional();
/**
 * The Phase-0 deduplication outputs, shared by Claim and Fact — ADR-0032.
 *
 * The server COMPUTES these (src/domain/dedup.ts) and returns them on every
 * read, and until now the published read schema declared none of them. A Zod
 * consumer generated from that schema is non-strict, so it dropped all four
 * silently: the caller saw a clean object with the dedup verdict missing, and
 * nothing anywhere reported a problem. Declared here so the contract admits
 * what the service actually sends.
 */
const dedupReadFields = {
  canonicalForm: {
    type: "string",
    description:
      "DERIVED (Phase-0 dedup): the normalized statement the duplicate check hashes. Server-computed; "
      + "never accepted from the request body.",
  },
  canonicalHashValue: {
    type: "string",
    description: "DERIVED: SHA-256 of `canonicalForm`. Unique per problem where present — the database backstop for exact duplicates.",
  },
  deduplicationConfidence: {
    type: "number",
    minimum: 0,
    maximum: 1,
    description: "DERIVED: confidence of the duplicate verdict recorded at `deduplicatedAt`.",
  },
  deduplicatedAt: {
    type: "string",
    format: "date-time",
    description: "DERIVED: when the duplicate check last ran for this row. Absent means it has not run.",
  },
} as const;

const strategyBasis = z.enum(["SB:TXT", "SB:LIT", "SB:DRV", "SB:HEU", "SB:ELM", "SB:CNT", "SB:EXT"]);
const anyOperator = z.enum(ANY_OPERATORS);
const failureModeSchema = z
  .object({
    code: z.enum(["FM:SUN", "FM:SIN", "FM:PRE", "FM:EXE", "FM:EXI", "FM:CPX", "FM:KNG", "FM:UND"]),
    fault: z.enum(["Strategy", "Execution", "Neither", "Unknown"]),
    detail: reqText,
  })
  .strict();
const predictedFailureModeSchema = z
  .object({
    code: z.enum(["FM:SUN", "FM:SIN", "FM:PRE", "FM:EXE", "FM:EXI", "FM:CPX", "FM:KNG", "FM:UND"]),
    fault: z.enum(["Strategy", "Execution", "Neither", "Unknown"]).optional(),
    detail: optText,
  })
  .strict();
const insightSchema = z
  .object({
    id: z.string().regex(/^I-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/),
    type: z.enum(["IN:EXC", "IN:CST", "IN:RED", "IN:BND", "IN:STR", "IN:TOL", "IN:NEG", "IN:BRG"]),
    scope: z.enum(["IS:LOC", "IS:FAM", "IS:UNI", "IS:TRN"]),
    confidence: enumOf(evidenceType),
    statement: reqText,
    actionable: z.boolean(),
  })
  .strict();
const residueSchema = z
  .object({
    reusable: z.boolean(),
    artifacts: z.array(
      z
        .object({
          type: z.enum(["AR:PSL", "AR:CMP", "AR:PRF", "AR:COD", "AR:RED", "AR:DAT", "AR:FRM"]),
          description: reqText,
        })
        .strict(),
    ),
    reuseConditions: optText,
  })
  .strict();
const watchAffectsSchema = z
  .object({
    directionId: optText,
    claimId: optText,
    factId: optText,
  })
  .strict();
// BCP-VOCAB §6.3 — one operator assignment (CL:PRI/SEC/GEN). The operator family
// (SBO vs GBO) and status legality are cross-checked by breakthroughClassificationErrors.
const classificationAssignmentSchema = z
  .object({
    operator: z.enum(BREAKTHROUGH_OPERATORS),
    status: z.enum(ASSIGNMENT_STATUSES),
    layer: z.enum(S_LAYERS).optional(),
    affirmativeCount: z.coerce.number().int().nonnegative().optional(),
    diagnostics: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .strict();
const mbcCheckSchema = z
  .object({
    "MBC-1": z.boolean(),
    "MBC-2": z.boolean(),
    "MBC-3": z.boolean(),
    "MBC-4": z.boolean(),
  })
  .strict();
const reclassificationEntrySchema = z
  .object({ date: reqText, fromPrimary: optText, toPrimary: reqText, reason: reqText })
  .strict();

/** A CRUD entity: its table, REST resource name, and request schemas. */
export interface EntityDef {
  /** Singular PascalCase name (OpenAPI operationId stem, RBAC op stem). */
  name: string;
  /** Plural kebab/lower resource path segment. */
  resource: string;
  table: PgTableWithColumns<any>;
  /** Body schema for POST (server sets id/createdAt/updatedAt/version). */
  create: z.ZodTypeAny;
  /** Body schema for PATCH (all fields optional; OCC bumps version). */
  update: z.ZodTypeAny;
  /**
   * FRAME Phase 0 deduplication (hash-only). When set, the CRUD factory
   * canonicalizes `textField`, hashes it, and rejects a create whose hash
   * already exists within the same `scopeField` value (see src/domain/dedup.ts).
   * The table MUST carry `canonical_form` / `canonical_hash_value` columns.
   */
  dedup?: { textField: string; scopeField: string };
  /**
   * Composite natural key: a create whose values for these fields all match an
   * existing row is refused as a duplicate (409). Enforced in the factory (the
   * pg-mem harness does not honour composite unique indexes) AND by a real
   * unique index in the schema for defence-in-depth on production postgres.
   */
  uniqueBy?: readonly string[];
  /**
   * Fields required at ADMISSION (in `<Name>Create.required`) but possibly
   * absent on rows that predate the requirement (ADR-0014 migration rule:
   * legacy NULLs stay, only new admissions are gated). Listed fields are
   * excluded from the READ schema's `required` so the published contract
   * matches what GET can actually return.
   */
  readOptional?: readonly string[];
  /**
   * SERVER-SET fields returned by GET but absent from the Create/Update
   * schemas by design (system state: quarantine, dirty flags, void stamps,
   * conflict resolutions). Declared on the READ schema — never required,
   * never writable — so the published contract admits what the server
   * actually returns and schema-faithful consumers stop stripping them.
   */
  serverReadFields?: Readonly<Record<string, Record<string, unknown>>>;
  /**
   * TRANSIENT write-only fields: accepted on create/update to parameterize a
   * gate, stripped before storage (ADR-0013/0017 `frameSessionId`). A GET can
   * never return them, so they are excluded from the READ schema.
   */
  transientFields?: readonly string[];
  /**
   * Lifecycle-transition audit (product-definition §6.2). When set, any PATCH
   * that changes `stateField` to a NEW value appends a row to `auditTable`
   * (linked via `refField` → the entity id), atomically with the update. The
   * transition is rejected (422) unless the body carries an explicit
   * `changedByAgentId`, because provenance is never inferred (CLAUDE.md Rule 2).
   * An optional `changeReason` is stored on the audit row.
   */
  lifecycleAudit?: {
    stateField: string;
    auditTable: PgTableWithColumns<any>;
    refField: string;
  };
  /**
   * FRAME Phase 1a semantic near-duplicate detection. When set, after the
   * exact-hash gate misses, the factory compares the candidate's
   * (subjectField, predicateField) triple against existing rows in the same
   * `scopeField` under the curated entity/property equivalence tables. A match
   * does NOT reject — it accepts the row and records an `entity_equivalence`
   * audit verdict flagged for human review (product-definition §2.1). The table
   * MUST carry the `subject` / `predicate` triple columns.
   */
  semanticDedup?: { subjectField: string; predicateField: string; scopeField: string };
  references?: ReferenceDescriptor[];
}

// Helper: build {create, update} from a base shape + optional cross-field rule.
function schemas(
  shape: z.ZodRawShape,
  refine?: (data: any, ctx: any) => void,
): { create: z.ZodTypeAny; update: z.ZodTypeAny } {
  const base = z.object(shape).strict();
  const create = refine ? base.superRefine(refine) : base;
  // PATCH: every field optional, no required-field cross checks (a partial
  // update cannot re-assert presence invariants the row already satisfies).
  const update = z.object(shape).strict().partial();
  return { create, update };
}

// ── ENTITY REGISTRY ──────────────────────────────────────────────────────────
export const ENTITIES: EntityDef[] = [
  {
    name: "Problem",
    resource: "problems",
    table: problems,
    ...schemas({
      title: z.string().min(1).max(300),
      domain: z.string().min(1).max(300),
      target: reqText,
      statement: optText,
      formalizationLevel: optText,
      context: jsonOpt,
      assumptions: jsonOpt,
      rules: jsonOpt,
      constants: jsonOpt,
      interpretations: jsonOpt,
      model: jsonOpt,
      maxDepth: z.coerce.number().int().min(0).optional(),
      problemVerdict: enumOf(problemVerdict).optional(),
      verdictConfidence: score01.optional(),
      verdictBasis: optText,
      parameterRange: optText,
      description: optText,
    }),
  },
  {
    name: "Agent",
    resource: "agents",
    table: agents,
    // ADR-0022: derived on read from the agent's own claims — never asserted.
    serverReadFields: {
      totalAssertions: { type: "integer", minimum: 0, description: "DERIVED: claims this agent authored." },
      confirmedAssertions: { type: "integer", minimum: 0, description: "DERIVED: those claims now in an evidence-backed positive state (VRF or DRV)." },
      refutedAssertions: { type: "integer", minimum: 0, description: "DERIVED: those claims now refuted (RFT)." },
      disputedAssertions: { type: "integer", minimum: 0, description: "DERIVED: those claims quarantined by an unresolved contradiction (ADR-0014)." },
      trustScore: {
        type: ["number", "null"],
        description:
          "NOT YET DERIVED, and never asserted. A score requires a POLICY — how a refutation weighs "
          + "against a confirmation — which is an operator decision, not a computation. Inventing one "
          + "here would re-create the defect ADR-0022 removes, so it is reported absent (null) until "
          + "the policy is set. Use the four counters, which are unambiguous.",
      },
    },
    ...schemas({
      type: enumOf(agentType),
      name: reqText,
      status: enumOf(agentStatus).optional(),
      email: z.string().email().optional(),
      organization: optText,
      role: optText,
      expertise: strArrayOpt,
      credentials: jsonOpt,
      // G3: first-class model identity (e.g. "claude-opus-4-8").
      model: optText,
      modelProvider: optText,
      modelVersion: optText,
      modelFamily: optText,
      systemPrompt: optText,
      temperature: z.coerce.number().min(0).max(2).transform((n) => n.toString()).optional(),
      maxTokens: z.coerce.number().int().positive().optional(),
      // ADR-0022 (S6): trustScore and the assertion counters are NOT writable.
      // They were accepted as input and computed by nothing — a hand-typed
      // number where PURPOSE.md requires a derived one. They now live in
      // serverReadFields and are computed from the claims themselves.
      // G3: activity timestamps optional — an agent can be registered from
      // identity alone (name + model).
      firstSeen: tsOpt,
      lastSeen: tsOpt,
      retiredAt: tsOpt,
      notes: optText,
    }),
  },
  {
    name: "Claim",
    resource: "claims",
    table: claims,
    dedup: { textField: "statement", scopeField: "problemId" },
    // Pre-5.0.0 rows keep NULL falsifiers (ADR-0014): required to admit, not to read.
    readOptional: ["falsifier"],
    serverReadFields: {
      dirty: { type: "boolean", description: "System-set (ADR-0013): a dependency was touched; the sweep clears it." },
      dirtiedAt: { type: "string", format: "date-time" },
      quarantined: { type: "boolean", description: "System-set (ADR-0014): held by an unresolved contradiction; unusable as a premise." },
      writePath: {
        type: "string",
        description:
          "System-set (ADR-0030): how this row reached the database. 'api' means it came through "
          + "this service; 'direct' means it did not. Stamped by a database trigger from the "
          + "transaction's `app.write_path`, so a client-supplied value is refused — a writer that "
          + "can set its own provenance provides none. Diagnosis, not prevention.",
      },
      ...dedupReadFields,
    },
    lifecycleAudit: { stateField: "lifecycleStatus", auditTable: claimAuditLog, refField: "claimId" },
    semanticDedup: { subjectField: "subject", predicateField: "predicate", scopeField: "problemId" },
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "agentId", target: "agents", policy: "STRICT" },
      { field: "supersededBy", target: "claims", policy: "ADVISORY" },
    ],
    ...schemas(
      {
        problemId: reqText,
        agentId: reqText,
        statement: longText.min(1),
        formalExpression: optText,
        domainContext: reqText,
        kind: enumOf(claimKind),
        subject: optText,
        predicate: optText,
        object: optText,
        confidenceLevel: enumOf(confidenceLevel).optional(),
        confidenceScore: score01.optional(),
        confidenceRationale: optText,
        provenanceSourceType: enumOf(provenanceSourceType).optional(),
        provenanceSourceLabel: optText,
        provenanceSourceUrl: optText,
        provenanceRetrievedAt: tsOpt,
        lifecycleStatus: enumOf(claimLifecycleStatus).optional(),
        qualityStatus: enumOf(qualityStatus).optional(),
        lifecyclePhase: enumOf(lifecyclePhase).optional(),
        claimedAt: tsOpt,
        supersededBy: optText,
        supersededAt: tsOpt,
        supersessionReason: optText,
        // ADR-0010 validity context (FRAME-VISION): optional, absent-when-unset.
        assumptions: strArrayOpt,
        validFrom: tsOpt,
        validUntil: tsOpt,
        // ADR-0014 (v5.0.0 flip): every claim is admitted WITH its operational
        // falsifier — an unfalsifiable claim is one the sweep can never touch.
        falsifier: reqText,
        critical: z.boolean().optional(),
        minStrength: enumOf(evidenceStrength).optional(),
      },
      (data, ctx) => {
        // CHECK lifecycle_superseded_requires_replacement.
        if (data.lifecycleStatus === "superseded" && data.supersededBy == null) {
          ctx.addIssue({
            code: "custom",
            message: "lifecycleStatus 'superseded' requires supersededBy",
            path: ["supersededBy"],
          });
        }
      },
    ),
  },
  {
    name: "Work",
    resource: "works",
    table: works,
    serverReadFields: {
      externalId: {
        type: "string",
        description:
          "Stable external identifier (\"arxiv:2401.00001\", \"pubmed:38000000\") set by bulk import to make "
          + "re-import idempotent. Returned on every read; not writable through CRUD.",
      },
    },
    ...schemas({
      kind: enumOf(workKind),
      title: reqText,
      authorsFreeText: strArrayOpt,
      year: z.coerce.number().int().min(0).max(2100).optional(),
      venue: optText,
      publisher: optText,
      doi: optText,
      isbn: optText,
      issn: optText,
      url: z.string().url().optional(),
      language: iso639,
      pageCount: z.coerce.number().int().positive().optional(),
      translationOf: optText,
      editionOf: optText,
      authority: optText,
      peerReview: enumOf(peerReviewStatus).optional(),
      parameterRange: optText,
      coversParameterRange: z.boolean().optional(),
    }),
  },
  {
    name: "Quotation",
    resource: "quotations",
    table: quotations,
    // Server-set by POST /quotations/{id}/resolve and re-stamped by the sweep's
    // GT-4 re-verification (src/application/frame/sweep.ts). ADR-0005 makes a
    // quotation's resolvability part of what the evidence IS, so a consumer that
    // silently drops these cannot tell a verified span from an unchecked one.
    serverReadFields: {
      resolvedAt: {
        type: "string",
        format: "date-time",
        description: "When this quotation was last resolved against its source. Absent means never resolved.",
      },
      resolvedMatch: {
        type: "boolean",
        description: "Whether the stored body matched the source span at `resolvedAt`. False is a live mismatch, not an error.",
      },
      resolvedDigest: {
        type: "string",
        description: "SHA-256 of the source span seen at `resolvedAt`, so a later drift is provable rather than asserted.",
      },
    },
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "workId", target: "works", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      workId: reqText,
      locator: reqText,
      // ADR-0005 — structured pointer into a source system. Optional: physical
      // sources keep only the free-text locator. Resolution fields
      // (resolvedAt/resolvedMatch/resolvedDigest) are server-set by
      // POST /quotations/{id}/resolve and deliberately absent here.
      sourceLocator: sourceLocatorSchema.optional(),
      body: longText.min(1),
      bodyLanguage: z.string().regex(/^[a-z]{2}$/, "must be a 2-letter ISO 639-1 code"),
      emphasis: optText,
      omissionsPresent: z.boolean().optional(),
      translatedFrom: optText,
    }),
  },
  {
    name: "Evidence",
    resource: "evidence",
    table: evidence,
    serverReadFields: {
      voidedAt: { type: "string", format: "date-time", description: "Server-stamped when lifecycle becomes voided (terminal)." },
    },
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "claimId", target: "claims", policy: "STRICT" },
      { field: "workId", target: "works", policy: "ADVISORY" },
      { field: "quotationId", target: "quotations", policy: "STRICT" },
      // ADR-0033: the execution that produced this evidence. STRICT and
      // problem-scoped — naming a trial that does not exist, or one belonging to
      // another problem, is worse than naming none, because it reads as
      // provenance while pointing somewhere else.
      { field: "trialId", target: "trials", scopeField: "problemId", policy: "STRICT" },
      { field: "addedByAgentId", target: "agents", policy: "STRICT" },
    ],
    ...schemas(
      {
        problemId: reqText,
        claimId: reqText,
        // G1: a source work is optional — generated evidence (computation,
        // derivation, enumeration, witness) cites no work.
        workId: optText,
        quotationId: optText,
        locator: optText,
        supports: z.boolean(),
        relevanceScore: score01.optional(),
        kind: enumOf(evidenceKind),
        evidenceType: enumOf(evidenceType).optional(),
        extractedText: optText,
        addedByAgentId: reqText,
        addedAt: tsReq,
        // ADR-0033. OPTIONAL: a hand derivation, an import or a pinned citation
        // legitimately has no execution behind it, so this is a link, never a
        // requirement. The sweep lints execution-backed evidence that omits it.
        trialId: optText,
        note: optText,
        // ADR-0011 (VISION v2): strength tier (defaulted from evidenceType in
        // the factory), environment binding, lifecycle, certificates.
        strength: enumOf(evidenceStrength).optional(),
        environment: jsonOpt,
        lifecycle: enumOf(evidenceLifecycle).optional(),
        voidNote: optText,
        certificateRef: optText,
        certificateManifestRoot: z.string().regex(/^[0-9a-f]{64}$/, "must be 64 lowercase hex (sha256)").optional(),
      },
      (data, ctx) => {
        // G1: evidence must be substantiated, but a `note` describing it is a
        // valid substantiation for generated evidence (no work to anchor into).
        if (
          data.quotationId == null &&
          data.locator == null &&
          data.extractedText == null &&
          data.note == null
        ) {
          ctx.addIssue({
            code: "custom",
            message: "evidence requires one of quotationId, locator, extractedText, or note",
            path: ["note"],
          });
        }
      },
    ),
  },
  {
    name: "Citation",
    resource: "citations",
    table: citations,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "citingClaimId", target: "claims", policy: "STRICT" },
      { field: "citedWorkId", target: "works", policy: "STRICT" },
      { field: "citedQuotationId", target: "quotations", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      citingClaimId: reqText,
      citedWorkId: reqText,
      citedQuotationId: optText,
      kind: enumOf(citationKind),
      rationale: optText,
      readAt: tsOpt,
      citingSection: optText,
      citingLocator: optText,
    }),
  },
  {
    name: "Verification",
    resource: "verifications",
    table: verifications,
    references: [
      { field: "claimId", target: "claims", policy: "STRICT" },
      { field: "verifiedByAgentId", target: "agents", policy: "STRICT" },
    ],
    ...schemas({
      claimId: reqText,
      verifiedByAgentId: reqText,
      verifiedAt: tsReq,
      verificationMethod: reqText,
      result: z.boolean(),
      confidenceFromVerification: enumOf(confidenceLevel),
      reproducible: z.boolean().optional(),
      reproducibilityNotes: optText,
      notes: optText,
      // ADR-0010 verifier pinning: RE-CRT manifest-root discipline for the
      // verifier itself (64 lowercase hex), so a sweep-era recheck can name
      // what would need rerunning.
      verifierRef: optText,
      verifierManifestRoot: z.string().regex(/^[0-9a-f]{64}$/, "must be 64 lowercase hex (sha256)").optional(),
    }),
  },
  {
    name: "Finding",
    resource: "findings",
    table: findings,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "testsHypothesisId", target: "claims", policy: "ADVISORY" },
      { field: "supportedByEvidence", target: "evidence", cardinality: "array", policy: "STRICT" },
    ],
    ...schemas(
      {
        problemId: reqText,
        statement: longText.min(1),
        testsHypothesisId: optText,
        outcome: enumOf(findingOutcome).optional(),
        supportedByEvidence: strArrayOpt,
      },
      (data, ctx) => {
        if (data.outcome != null && data.testsHypothesisId == null) {
          ctx.addIssue({
            code: "custom",
            message: "outcome requires testsHypothesisId",
            path: ["testsHypothesisId"],
          });
        }
      },
    ),
  },
  {
    name: "Fact",
    resource: "facts",
    table: facts,
    serverReadFields: { ...dedupReadFields },
    dedup: { textField: "statement", scopeField: "problemId" },
    semanticDedup: { subjectField: "subject", predicateField: "predicate", scopeField: "problemId" },
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "claimId", target: "claims", policy: "STRICT" },
      { field: "derivedFromFactIds", target: "facts", cardinality: "array", policy: "STRICT" },
    ],
    ...schemas(
      {
        problemId: reqText,
        claimId: optText,
        statement: longText.min(1),
        formalExpression: optText,
        domainContext: reqText,
        kind: enumOf(factKind),
        epistemicCategory: enumOf(claimKind).optional(),
        derivedFromFactIds: strArrayOpt,
        provisional: z.boolean().optional(),
        truthValue: enumOf(factTruthValue).optional(),
        authority: optText,
        sourceDescription: optText,
        subject: optText,
        predicate: optText,
        object: optText,
      },
      (data, ctx) => {
        if (data.kind === "derived" && (!Array.isArray(data.derivedFromFactIds) || data.derivedFromFactIds.length === 0)) {
          ctx.addIssue({
            code: "custom",
            message: "derived facts require derivedFromFactIds",
            path: ["derivedFromFactIds"],
          });
        }
      },
    ),
  },
  {
    name: "ClaimResolution",
    resource: "claim-resolutions",
    table: claimResolutions,
    references: [
      { field: "claimId", target: "claims", policy: "STRICT" },
      { field: "factId", target: "facts", policy: "STRICT" },
      { field: "resolvedByAgentId", target: "agents", policy: "STRICT" },
    ],
    ...schemas({
      claimId: reqText,
      factId: optText,
      resolvedByAgentId: reqText,
      resolvedAt: tsReq,
      outcome: enumOf(claimLifecycleStatus),
      reasoning: optText,
      evidenceConsidered: jsonOpt,
      confidenceLevel: enumOf(confidenceLevel).optional(),
    }),
  },
  {
    name: "WatchCondition",
    resource: "watch-conditions",
    table: watchConditions,
    references: [{ field: "problemId", target: "problems", policy: "STRICT" }],
    ...schemas({
      problemId: reqText,
      watching: reqText,
      triggerKind: enumOf(watchTriggerKind),
      predicate: optText,
      effect: enumOf(watchEffect),
      affects: watchAffectsSchema,
      resultingStatus: optText,
      watchSources: strArrayOpt,
      status: enumOf(watchStatus).optional(),
      evidenceTypeWhenTriggered: enumOf(evidenceType).optional(),
    }),
  },
  {
    name: "Observation",
    resource: "observations",
    table: observations,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "watchId", target: "watch-conditions", policy: "STRICT" },
      { field: "workId", target: "works", policy: "ADVISORY" },
    ],
    ...schemas(
      {
        problemId: reqText,
        watchId: reqText,
        statement: longText.min(1),
        evidenceType: enumOf(evidenceType),
        workId: optText,
        observedAt: tsReq,
      },
      (data, ctx) => {
        if (data.evidenceType === "E:HEU" || data.evidenceType === "E:NIL") {
          ctx.addIssue({
            code: "custom",
            message: "an observation needs at least E:REF/E:CMP-grade evidence",
            path: ["evidenceType"],
          });
        }
      },
    ),
  },
  {
    name: "ClaimRelationship",
    resource: "claim-relationships",
    table: claimRelationships,
    serverReadFields: {
      conflictResolution: { type: "string", enum: ["scope-repair", "supersession", "refutation"], description: "Set by resolve-conflict; an already-resolved edge refuses re-resolution." },
      conflictResolvedAt: { type: "string", format: "date-time" },
    },
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "fromClaimId", target: "claims", policy: "STRICT" },
      { field: "toClaimId", target: "claims", policy: "STRICT" },
    ],
    ...schemas(
      {
        problemId: reqText,
        fromClaimId: reqText,
        toClaimId: reqText,
        type: enumOf(claimRelationshipType),
        rationale: optText,
        // ADR-0021: PERSISTED. Required on a `depends_on` write (that edge IS an
        // implicit justification set, ADR-0012) and refused there when absent;
        // left null on `contradicts`, which stays ungated by design because
        // recording a contradiction is how a quarantine gets resolved.
        frameSessionId: optText,
      },
      (data, ctx) => {
        if (data.fromClaimId === data.toClaimId) {
          ctx.addIssue({ code: "custom", message: "fromClaimId and toClaimId must differ", path: ["toClaimId"] });
        }
      },
    ),
  },
  {
    name: "Clause",
    resource: "clauses",
    table: clauses,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "claimId", target: "claims", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      claimId: optText,
      type: enumOf(clauseType),
      statement: longText.min(1),
      status: enumOf(clauseStatus).optional(),
      verdictCritical: z.boolean().optional(),
      evidence: enumOf(evidenceType).optional(),
      nodeVerdict: enumOf(nodeVerdict).optional(),
      note: optText,
    }),
  },
  {
    name: "ClauseStatusUpdate",
    resource: "clause-status-updates",
    table: clauseStatusUpdates,
    references: [
      { field: "clauseId", target: "clauses", policy: "STRICT" },
      { field: "toolRef", target: "external", policy: "EXTERNAL" },
    ],
    ...schemas({
      clauseId: reqText,
      previousStatus: enumOf(clauseStatus).optional(),
      status: enumOf(clauseStatus),
      evidence: enumOf(evidenceType).optional(),
      toolRef: optText,
      note: optText,
      at: tsReq,
    }),
  },
  {
    name: "Construction",
    resource: "constructions",
    table: constructions,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "referenceIds", target: "works", cardinality: "array", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      name: reqText,
      inputSpec: longText.min(1),
      outputSpec: longText.min(1),
      method: longText.min(1),
      coverage: longText.min(1),
      operator: optText,
      failureAt: z.array(z.record(z.string(), z.unknown())).optional(),
      referenceIds: strArrayOpt,
    }),
  },
  {
    name: "Obstruction",
    resource: "obstructions",
    table: obstructions,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "claimId", target: "claims", policy: "ADVISORY" },
      { field: "verifiedBy", target: "trials", policy: "ADVISORY" },
      // ADR-0008: defeat edges — a validated bypass names the barriers it
      // defeats. Existence is STRICT; endpoint typing (targets must be
      // Blocking/Partial) is enforced in the factory with a lookup.
      { field: "defeats", target: "obstructions", cardinality: "array", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      claimId: optText,
      kind: enumOf(obstructionKind),
      description: longText.min(1),
      formalStatement: longText.min(1),
      severity: enumOf(obstructionSeverity),
      blocks: z.array(z.string().min(1)),
      blockingStrength: score01.optional(),
      defeats: z.array(z.string().min(1)).optional(),
      qualityStatus: enumOf(qualityStatus).optional(),
      evidenceType: enumOf(evidenceType).optional(),
      verifiedBy: optText,
    }),
  },
  {
    name: "Reduction",
    resource: "reductions",
    table: reductions,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "referenceWorkId", target: "works", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      from: reqText,
      to: reqText,
      direction: enumOf(reductionDirection),
      referenceWorkId: optText,
      note: optText,
    }),
  },
  {
    name: "FormalModel",
    resource: "formal-models",
    table: formalModels,
    references: [{ field: "problemId", target: "problems", policy: "STRICT" }],
    ...schemas({
      problemId: reqText,
      modelType: enumOf(formalModelType),
      payload: z.record(z.string(), z.unknown()),
      status: enumOf(formalModelStatus),
      verification: optText,
      parameterRange: optText,
      coversParameterRange: z.boolean().optional(),
    }),
  },
  {
    name: "FrameSession",
    resource: "frame-sessions",
    table: frameSessions,
    serverReadFields: {
      revalidatedAt: {
        type: "string",
        format: "date-time",
        description:
          "ADR-0022 (S5): this session's revalidation watermark — a claim is dirty FOR THIS SESSION when it "
          + "changed after this timestamp. Server-set by the sweep; absent until this session sweeps, where "
          + "`startedAt` is the fallback. A consumer that drops it cannot compute its own review queue.",
      },
    },
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "agentId", target: "agents", policy: "STRICT" },
      { field: "resumptionId", target: "resumptions", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      agentId: reqText,
      formalizationLevel: enumOf(formalizationLevel),
      toolsAvailable: z.array(enumOf(toolClass)).optional(),
      toolsUnavailable: z.array(enumOf(toolClass)).optional(),
      resourceLimits: z.array(z.object({ dimension: reqText, threshold: reqText }).strict()).optional(),
      startedAt: tsReq,
      verdict: enumOf(problemVerdict).optional(),
      confidence: score01.optional(),
      changeCondition: optText,
      terminationReason: enumOf(terminationReason).optional(),
      resumptionId: optText,
    }),
  },
  {
    // ADR-0007 Phase 1 — the FRAME-VISION clean-slate rule: a session's
    // disposition toward a claim, orthogonal to the claim's epistemic state
    // (only evidence moves that, via the ADR-0003 transition matrix).
    name: "SessionAssessment",
    resource: "session-assessments",
    table: sessionAssessments,
    references: [
      { field: "frameSessionId", target: "frame-sessions", policy: "STRICT" },
      { field: "claimId", target: "claims", policy: "STRICT" },
    ],
    uniqueBy: ["frameSessionId", "claimId"],
    ...schemas({
      frameSessionId: reqText,
      claimId: reqText,
      disposition: enumOf(sessionDisposition).optional(),
      rationale: optText,
    }),
  },
  {
    // ADR-0012: justification sets — AND within, OR across. Acyclicity through
    // sets ∪ depends_on is enforced by the factory hook with a lookup.
    name: "JustificationSet",
    resource: "justification-sets",
    table: justificationSets,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "claimId", target: "claims", policy: "STRICT" },
      { field: "members", target: "claims", cardinality: "array", policy: "STRICT" },
      { field: "frameSessionId", target: "frame-sessions", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      claimId: reqText,
      members: z.array(z.string().min(1)).min(1),
      note: optText,
      // ADR-0021: the acting session, now REQUIRED and PERSISTED. It gates the
      // write on member dispositions (ADR-0013) and records who leaned on what.
      // Optional in the shape so the refusal is the FRAME `session-required`
      // envelope (law + remediation an agent can dispatch on) rather than a
      // bare Zod "field missing".
      frameSessionId: optText,
    }),
  },
  {
    name: "ProposedTrial",
    resource: "proposed-trials",
    table: proposedTrials,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "sessionId", target: "frame-sessions", policy: "ADVISORY" },
      { field: "directionId", target: "directions", targetKey: "directionId", scopeField: "problemId", policy: "STRICT" },
      { field: "targetClauses", target: "clauses", cardinality: "array", policy: "STRICT" },
      { field: "dependsOn", target: "proposed-trials", cardinality: "array", policy: "ADVISORY" },
      { field: "supersededBy", target: "proposed-trials", policy: "ADVISORY" },
    ],
    ...schemas(
      {
        problemId: reqText,
        sessionId: optText,
        directionId: reqText,
        label: reqText,
        strategyType: enumOf(strategyType),
        basis: strategyBasis,
        novelty: enumOf(noveltyCode),
        operator: anyOperator,
        compositionPattern: enumOf(compositionPattern).optional(),
        targetClauses: strArrayOpt,
        prerequisites: strArrayOpt,
        plannedSteps: z.array(z.string().min(1)),
        toolNeeds: z.array(enumOf(toolClass)).optional(),
        expectedLeverage: reqText,
        risk: reqText,
        frontier: enumOf(frontierStatus),
        dependsOn: strArrayOpt,
        rank: intOpt,
        successCriterion: optText,
        predictedFailureMode: predictedFailureModeSchema.optional(),
        // Supersession (orthogonal to `frontier`, which records the last
        // viability assessment even after a proposal is retired). A proposal is
        // superseded iff `supersededAt` is set; `supersededBy` names the
        // replacement proposal (no DB-level FK, mirroring trials.supersedes).
        supersededBy: optText,
        supersededAt: tsOpt,
        supersedeReason: optText,
      },
      (data, ctx) => {
        // A replacement pointer or reason is only meaningful on a superseded
        // proposal — require the `supersededAt` marker when either is present.
        if ((data.supersededBy != null || data.supersedeReason != null) && data.supersededAt == null) {
          ctx.addIssue({
            code: "custom",
            message: "supersededBy/supersedeReason require supersededAt (the supersession marker)",
            path: ["supersededAt"],
          });
        }
      },
    ),
  },
  {
    name: "StatusCorrection",
    resource: "status-corrections",
    table: statusCorrections,
    references: [{ field: "problemId", target: "problems", policy: "STRICT" }],
    ...schemas({
      problemId: reqText,
      statement: reqText,
      reason: optText,
      oldStatus: z.record(z.string(), z.string()).optional(),
      newStatus: z.record(z.string(), z.string()).optional(),
      oldLabel: optText,
      newLabel: optText,
    }),
  },
  {
    name: "Direction",
    resource: "directions",
    table: directions,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      // ADR-0030: the direction→construction edge that lets a trial's outcome
      // reach the construction frontier. STRICT and problem-scoped — a
      // direction may not name a construction from another problem.
      { field: "constructionId", target: "constructions", scopeField: "problemId", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      directionId: reqText,
      status: enumOf(frontierStatus),
      constructionId: optText,
      label: reqText,
      basis: strArrayOpt,
      proposed: z.boolean().optional(),
    }),
  },
  {
    name: "Resumption",
    resource: "resumptions",
    table: resumptions,
    references: [{ field: "problemId", target: "problems", policy: "STRICT" }],
    ...schemas({
      problemId: reqText,
      dead: strArrayOpt,
      promising: strArrayOpt,
      untried: strArrayOpt,
      nextAction: optText,
      doNotRepeat: strArrayOpt,
      promisingAdditions: strArrayOpt,
      doNotRepeatAdditions: strArrayOpt,
    }),
  },
  {
    name: "AttackPlan",
    resource: "attack-plans",
    table: attackPlans,
    references: [{ field: "problemId", target: "problems", policy: "STRICT" }],
    ...schemas({
      problemId: reqText,
      status: reqText,
      goal: reqText,
      basis: jsonOpt,
      plannedGates: z.array(z.record(z.string(), z.unknown())).optional(),
      doNotRepeat: strArrayOpt,
      executed: strArrayOpt,
    }),
  },
  {
    name: "ReviewPatch",
    resource: "review-patches",
    table: reviewPatches,
    references: [{ field: "problemId", target: "problems", policy: "STRICT" }],
    ...schemas({
      problemId: reqText,
      status: reqText,
      keepProblemVerdict: enumOf(problemVerdict).optional(),
      note: optText,
      appliedAt: tsOpt,
    }),
  },
  {
    name: "ToolingUpdate",
    resource: "tooling-updates",
    table: toolingUpdates,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "addedByAgentId", target: "agents", policy: "ADVISORY" },
      { field: "artifact", target: "external", policy: "EXTERNAL" },
    ],
    ...schemas({
      problemId: reqText,
      status: reqText,
      keepProblemVerdict: enumOf(problemVerdict).optional(),
      appliedAt: tsOpt,
      addedByAgentId: optText,
      artifact: optText,
      note: optText,
      producedEvidence: z.array(enumOf(evidenceType)).optional(),
    }),
  },
  {
    name: "ArchivedRecord",
    resource: "archived-records",
    table: archivedRecords,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "originalId", target: "external", policy: "EXTERNAL" },
    ],
    ...schemas({
      problemId: reqText,
      fromCollection: reqText,
      originalId: reqText,
      reason: reqText,
      supersededAt: tsOpt,
      record: z.record(z.string(), z.unknown()),
    }),
  },
  {
    name: "Trial",
    resource: "trials",
    table: trials,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "frameSessionId", target: "frame-sessions", policy: "ADVISORY" },
      { field: "studioId", target: "studios", policy: "ADVISORY" },
      { field: "parent", target: "trials", policy: "ADVISORY" },
      { field: "agentId", target: "agents", policy: "STRICT" },
      { field: "targets", target: "claims", cardinality: "array", policy: "ADVISORY" },
      { field: "discharges", target: "directions", targetKey: "directionId", scopeField: "problemId", policy: "STRICT" },
      { field: "proposalId", target: "proposed-trials", policy: "ADVISORY" },
      { field: "supersedes", target: "trials", policy: "ADVISORY" },
      { field: "blockedBy", target: "trials", cardinality: "array", policy: "ADVISORY" },
    ],
    ...schemas(
      {
        problemId: reqText,
        frameSessionId: optText,
        studioId: optText,
        parent: optText,
        agentId: reqText,
        timestamp: tsReq,
        targets: strArrayOpt,
        discharges: optText,
        proposalId: optText,
        strategy: z
          .object({
            type: enumOf(strategyType),
            operator: optText,
            decomposition: optText,
            description: reqText,
            basis: strategyBasis,
            novelty: enumOf(noveltyCode),
            prerequisites: strArrayOpt,
          })
          .strict(),
        execution: z
          .object({
            stepsCompleted: z.coerce.number().int().min(0),
            stepsTotal: z.union([z.coerce.number().int().positive(), z.literal("?")]),
            haltedAt: optText,
            haltedReason: z.enum(["HR:CMP", "HR:CTR", "HR:CPX", "HR:DEP", "HR:ERR", "HR:INF", "HR:ABN", "HR:EXT"]),
            steps: z.array(
              z
                .object({
                  index: z.coerce.number().int().min(0),
                  action: reqText,
                  output: optText,
                  status: enumOf(qualityStatus),
                  evidence: enumOf(evidenceType),
                  note: optText,
                })
                .strict(),
            ),
            // ADR-0004 D3: plural — a replicated computational trial reports
            // several measurements; `interval` states a confidence interval.
            progressMetrics: z
              .array(
                z
                  .object({
                    label: reqText,
                    value: z.coerce.number(),
                    unit: optText,
                    // Optional: a pure measurement carries no objective; an
                    // objective metric states which way is better.
                    direction: z.enum(["minimize", "maximize"]).optional(),
                    target: z.coerce.number().optional(),
                    isExact: z.boolean().optional(),
                    interval: z
                      .object({
                        lo: z.coerce.number(),
                        hi: z.coerce.number(),
                        confidence: z.coerce.number().min(0).max(1),
                      })
                      .strict()
                      .optional(),
                  })
                  .strict(),
              )
              .optional(),
          })
          .strict(),
        outcome: enumOf(trialOutcome),
        // ADR-0033 — FRAME-VISION §Verifiers are claims too: "canaries in both
        // directions — accept known-good inputs, reject known-bad ones". Typed
        // rather than free jsonb: an untyped field would accept anything and the
        // lint would be reading noise. Optional, so existing trials stay writable.
        canaries: z
          .array(
            z
              .object({
                name: z.string().min(1),
                /** `accept` = a known-GOOD input the verifier must admit;
                 *  `reject` = a known-BAD one it must refuse. */
                direction: z.enum(["accept", "reject"]),
                passed: z.boolean(),
              })
              .strict(),
          )
          .optional(),
        failureMode: failureModeSchema.optional(),
        insights: z.array(insightSchema).optional(),
        residue: residueSchema.optional(),
        supersedes: optText,
        blockedBy: strArrayOpt,
        provenance: optText,
        parameters: jsonOpt,
      },
      (data, ctx) => {
        for (const message of trialHistoryErrors(data)) {
          ctx.addIssue({ code: "custom", message, path: ["outcome"] });
        }
      },
    ),
  },
  {
    // ADR-0004 D1/D2 — first-class artifact rows (trail.ttl §9.2 + RE-CRT 6.2
    // receipts). Inline `content` or external `bundlePath`; `verified` is
    // gated by artifactIntegrityErrors.
    name: "TrialArtifact",
    resource: "trial-artifacts",
    table: trialArtifacts,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "trialId", target: "trials", policy: "STRICT" },
    ],
    ...schemas(
      {
        problemId: reqText,
        trialId: reqText,
        kind: enumOf(artifactKind),
        description: reqText,
        mediaType: optText,
        content: z.unknown().optional(),
        bundlePath: optText,
        manifestRoot: optText,
        bundleDigest: optText,
        verified: z.boolean().optional(),
      },
      (data, ctx) => {
        for (const message of artifactIntegrityErrors(data)) {
          ctx.addIssue({ code: "custom", message });
        }
      },
    ),
  },
  {
    name: "GateRecord",
    resource: "gate-records",
    table: gateRecords,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "sessionId", target: "frame-sessions", policy: "ADVISORY" },
      { field: "clauseId", target: "clauses", policy: "ADVISORY" },
      // Trial → hasGateRecord: when a gate names its trial, the trial must exist.
      { field: "trialId", target: "trials", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      sessionId: optText,
      clauseId: optText,
      trialId: optText,
      gate: enumOf(gateCode),
      tool: enumOf(toolClass),
      query: reqText,
      result: reqText,
      producesEvidence: enumOf(evidenceType).optional(),
    }),
  },
  {
    name: "StructuralScan",
    resource: "structural-scans",
    table: structuralScans,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "sessionId", target: "frame-sessions", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      sessionId: optText,
      sTuple: z.array(z.record(z.string(), z.unknown())),
      operatorAssessments: z.array(z.record(z.string(), z.unknown())),
      gboAnalysis: z.array(z.record(z.string(), z.unknown())).optional(),
      rankedCandidates: z.array(z.record(z.string(), z.unknown())),
    }),
  },
  {
    // B6 — BCP-VOCAB classification of an executed attack (Trial). The structural
    // gating rules (one SBO primary, GBO-only generative, the MBC bar, NQ codes)
    // are enforced by breakthroughClassificationErrors; PALS's LAW at the boundary.
    name: "BreakthroughClassification",
    resource: "breakthrough-classifications",
    table: breakthroughClassifications,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "trialId", target: "trials", policy: "STRICT" },
      { field: "constructionId", target: "constructions", policy: "ADVISORY" },
      { field: "sessionId", target: "frame-sessions", policy: "ADVISORY" },
    ],
    ...schemas(
      {
        problemId: reqText,
        trialId: reqText,
        constructionId: optText,
        sessionId: optText,
        classificationLabel: z.enum(CLASSIFICATION_LABELS).optional(),
        primary: classificationAssignmentSchema.optional(),
        secondary: z.array(classificationAssignmentSchema).optional(),
        generative: z.array(classificationAssignmentSchema).optional(),
        compositionPattern: z.enum(COMPOSITION_PATTERNS).optional(),
        mbcCheck: mbcCheckSchema.optional(),
        qualifies: z.boolean().optional(),
        nqCode: z.enum(NQ_CODES).optional(),
        disputed: z.boolean().optional(),
        disputedAlternatives: z.array(reqText).optional(),
        changelog: z.array(reclassificationEntrySchema).optional(),
        ref: optText,
      },
      (data, ctx) => {
        for (const message of breakthroughClassificationErrors(data)) {
          ctx.addIssue({ code: "custom", message, path: ["classificationLabel"] });
        }
      },
    ),
  },
  {
    name: "FactRelationship",
    resource: "fact-relationships",
    table: factRelationships,
    references: [
      { field: "factId1", target: "facts", policy: "STRICT" },
      { field: "factId2", target: "facts", policy: "STRICT" },
    ],
    ...schemas(
      {
        factId1: reqText,
        factId2: reqText,
        relationshipType: enumOf(factRelationshipType),
        description: optText,
        strength: score01.optional(),
      },
      (data, ctx) => {
        if (data.factId1 === data.factId2) {
          ctx.addIssue({
            code: "custom",
            message: "factId1 and factId2 must differ (no self-relationship)",
            path: ["factId2"],
          });
        }
      },
    ),
  },
  {
    name: "Dispute",
    resource: "disputes",
    table: disputes,
    references: [
      { field: "claimId1", target: "claims", policy: "STRICT" },
      { field: "claimId2", target: "claims", policy: "STRICT" },
      { field: "openedByAgentId", target: "agents", policy: "STRICT" },
      { field: "resolvedByAgentId", target: "agents", policy: "ADVISORY" },
      { field: "preferredClaimId", target: "claims", policy: "ADVISORY" },
    ],
    ...schemas(
      {
        claimId1: reqText,
        claimId2: reqText,
        description: optText,
        openedByAgentId: reqText,
        openedAt: tsReq,
        outcome: enumOf(disputeOutcome).optional(),
        outcomeReasoning: optText,
        resolvedAt: tsOpt,
        resolvedByAgentId: optText,
        preferredClaimId: optText,
      },
      (data, ctx) => {
        if (data.claimId1 === data.claimId2) {
          ctx.addIssue({
            code: "custom",
            message: "claimId1 and claimId2 must differ (no self-dispute)",
            path: ["claimId2"],
          });
        }
      },
    ),
  },
  {
    name: "ClaimCorrection",
    resource: "claim-corrections",
    table: claimCorrections,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "originalClaimId", target: "claims", policy: "STRICT" },
      { field: "issuedByAgentId", target: "agents", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      originalClaimId: reqText,
      kind: enumOf(correctionKind),
      title: reqText,
      body: longText.min(1),
      issuedDate: tsOpt,
      noticeUrl: z.string().url().optional(),
      reason: optText,
      issuedByAgentId: optText,
    }),
  },
  {
    name: "ClaimAuditLog",
    resource: "claim-audit-log",
    table: claimAuditLog,
    references: [
      { field: "claimId", target: "claims", policy: "STRICT" },
      { field: "changedByAgentId", target: "agents", policy: "STRICT" },
    ],
    // ADR-0030 (A3): the quality axis and the system-actor columns are written
    // by the SYSTEM, never by a client — a caller that could author its own
    // audit row could author a false one. They are read-only surface.
    serverReadFields: {
      previousQualityStatus: {
        type: "string",
        description: "Quality axis before a system-derived mutation (ADR-0030). Null for authored lifecycle transitions.",
      },
      newQualityStatus: {
        type: "string",
        description: "Quality axis after a system-derived mutation, e.g. the sweep's VRF→OPN demotion (ADR-0030).",
      },
      previousQuarantined: {
        type: "boolean",
        description: "Quarantine axis before a system-derived change (ADR-0028). ADR-0014 makes a quarantined claim unusable as a premise.",
      },
      newQuarantined: {
        type: "boolean",
        description: "Quarantine axis after a system-derived change, e.g. a contradiction raised or resolved (ADR-0028).",
      },
      systemActor: {
        type: "string",
        description:
          "What acted when nobody authored the change: 'sweep', 'reconcile', … Exactly one of "
          + "`systemActor` and `changedByAgentId` is set — provenance is declared, never inferred.",
      },
      law: {
        type: "string",
        description: "The law that caused a system-derived mutation, resolvable at GET /frame/laws (ADR-0024).",
      },
    },
    ...schemas({
      claimId: reqText,
      previousState: enumOf(claimLifecycleStatus).optional(),
      // ADR-0030: optional on the write surface because a system-derived
      // mutation records the QUALITY axis instead. The database CHECK
      // (`claim_audit_log_records_a_transition`) holds that at least one axis
      // is present.
      newState: enumOf(claimLifecycleStatus).optional(),
      changedByAgentId: optText,
      changedAt: tsReq,
      reason: optText,
      metadata: jsonOpt,
    }),
  },
  {
    // FRAME Phase 1a — curated entity equivalence (entityA ≡ entityB within a
    // problem). Consumed by the semantic dedup gate's transitive closure.
    name: "EntityEquivalence",
    resource: "entity-equivalences",
    table: entityEquivalences,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "assertedByAgentId", target: "agents", policy: "STRICT" },
    ],
    ...schemas(
      {
        problemId: reqText,
        entityA: reqText,
        entityB: reqText,
        confidence: score01.optional(),
        rationale: optText,
        assertedByAgentId: reqText,
      },
      (data, ctx) => {
        if (data.entityA === data.entityB) {
          ctx.addIssue({ code: "custom", message: "entityA and entityB must differ", path: ["entityB"] });
        }
      },
    ),
  },
  {
    name: "PropertyEquivalence",
    resource: "property-equivalences",
    table: propertyEquivalences,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "assertedByAgentId", target: "agents", policy: "STRICT" },
    ],
    ...schemas(
      {
        problemId: reqText,
        propertyA: reqText,
        propertyB: reqText,
        confidence: score01.optional(),
        rationale: optText,
        assertedByAgentId: reqText,
      },
      (data, ctx) => {
        if (data.propertyA === data.propertyB) {
          ctx.addIssue({ code: "custom", message: "propertyA and propertyB must differ", path: ["propertyB"] });
        }
      },
    ),
  },
  {
    name: "OntologyAxiom",
    resource: "ontology-axioms",
    table: ontologyAxioms,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "assertedByAgentId", target: "agents", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      axiomType: enumOf(ontologyAxiomType),
      subject: reqText,
      predicate: reqText,
      object: reqText,
      confidence: score01.optional(),
      rationale: optText,
      assertedByAgentId: reqText,
    }),
  },
  {
    name: "CanonicalTripleCandidate",
    resource: "canonical-triple-candidates",
    table: canonicalTripleCandidates,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "sourceId", target: "external", policy: "EXTERNAL" },
      { field: "reviewedByAgentId", target: "agents", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      sourceTable: reqText,
      sourceId: optText,
      statement: longText.min(1),
      subject: reqText,
      predicate: reqText,
      object: optText,
      confidence: score01,
      extractionMethod: reqText,
      rationale: optText,
      sourceSpan: optText,
      status: enumOf(reviewStatus).optional(),
      reviewedByAgentId: optText,
      reviewedAt: tsOpt,
      reviewNote: optText,
      appliedAt: tsOpt,
    }),
  },
  {
    name: "ReasoningInference",
    resource: "reasoning-inferences",
    table: reasoningInferences,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "supportingAxiomIds", target: "ontology-axioms", cardinality: "array", policy: "ADVISORY" },
      { field: "propagatedToId", target: "external", policy: "EXTERNAL" },
      { field: "reviewedByAgentId", target: "agents", policy: "ADVISORY" },
    ],
    ...schemas({
      problemId: reqText,
      inferenceType: enumOf(reasoningInferenceType),
      subject: reqText,
      predicate: reqText,
      object: reqText,
      confidence: score01,
      reasoner: reqText,
      explanation: reqText,
      supportingAxiomIds: strArrayOpt,
      status: enumOf(reviewStatus).optional(),
      propagatedToTable: optText,
      propagatedToId: optText,
      reviewedByAgentId: optText,
      reviewedAt: tsOpt,
      reviewNote: optText,
    }),
  },
  {
    // FRAME Phase 3 (Evaluate) — documented limitation of a hypothesis/problem.
    name: "Limitation",
    resource: "limitations",
    table: limitations,
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "hypothesisId", target: "claims", policy: "ADVISORY" },
      { field: "createdByAgentId", target: "agents", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      hypothesisId: optText,
      statement: longText.min(1),
      scope: optText,
      createdByAgentId: reqText,
    }),
  },
];
