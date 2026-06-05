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
  attackPlans,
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
import { ANY_OPERATORS, trialHistoryErrors } from "../../domain/frame-core.js";
import type { ReferenceDescriptor } from "./references.js";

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
      trustScore: score01.optional(),
      totalAssertions: intOpt,
      confirmedAssertions: intOpt,
      refutedAssertions: intOpt,
      disputedAssertions: intOpt,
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
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "workId", target: "works", policy: "STRICT" },
    ],
    ...schemas({
      problemId: reqText,
      workId: reqText,
      locator: reqText,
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
    references: [
      { field: "problemId", target: "problems", policy: "STRICT" },
      { field: "claimId", target: "claims", policy: "STRICT" },
      { field: "workId", target: "works", policy: "ADVISORY" },
      { field: "quotationId", target: "quotations", policy: "STRICT" },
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
        note: optText,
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
    ...schemas(
      {
        problemId: reqText,
        fromClaimId: reqText,
        toClaimId: reqText,
        type: enumOf(claimRelationshipType),
        rationale: optText,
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
    ...schemas({
      problemId: reqText,
      claimId: optText,
      kind: enumOf(obstructionKind),
      description: longText.min(1),
      formalStatement: longText.min(1),
      severity: enumOf(obstructionSeverity),
      blocks: z.array(z.string().min(1)),
      qualityStatus: enumOf(qualityStatus).optional(),
      evidenceType: enumOf(evidenceType).optional(),
      verifiedBy: optText,
    }),
  },
  {
    name: "Reduction",
    resource: "reductions",
    table: reductions,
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
    name: "ProposedTrial",
    resource: "proposed-trials",
    table: proposedTrials,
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
    ...schemas({
      problemId: reqText,
      directionId: reqText,
      status: enumOf(frontierStatus),
      label: reqText,
      basis: strArrayOpt,
      proposed: z.boolean().optional(),
    }),
  },
  {
    name: "Resumption",
    resource: "resumptions",
    table: resumptions,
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
            progressMetric: z
              .object({
                label: reqText,
                value: z.coerce.number(),
                direction: z.enum(["minimize", "maximize"]),
                target: z.coerce.number().optional(),
                isExact: z.boolean().optional(),
              })
              .strict()
              .optional(),
          })
          .strict(),
        outcome: enumOf(trialOutcome),
        failureMode: failureModeSchema.optional(),
        insights: z.array(insightSchema).optional(),
        residue: residueSchema.optional(),
        supersedes: optText,
        blockedBy: strArrayOpt,
        provenance: optText,
      },
      (data, ctx) => {
        for (const message of trialHistoryErrors(data)) {
          ctx.addIssue({ code: "custom", message, path: ["outcome"] });
        }
      },
    ),
  },
  {
    name: "GateRecord",
    resource: "gate-records",
    table: gateRecords,
    ...schemas({
      problemId: reqText,
      sessionId: optText,
      clauseId: optText,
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
    name: "FactRelationship",
    resource: "fact-relationships",
    table: factRelationships,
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
    ...schemas({
      claimId: reqText,
      previousState: enumOf(claimLifecycleStatus).optional(),
      newState: enumOf(claimLifecycleStatus),
      changedByAgentId: reqText,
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
    ...schemas({
      problemId: reqText,
      hypothesisId: optText,
      statement: longText.min(1),
      scope: optText,
      createdByAgentId: reqText,
    }),
  },
];
