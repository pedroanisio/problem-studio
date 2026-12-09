// src/application extension zone.
// Generic CRUD handler factory for the frame_core domain. Unlike the
// legacy command handlers (which echo their input), these handlers PERSIST
// to Postgres via Drizzle and read back the stored row — real CRUD.
//
// Each handler reuses the exact production middleware chain the legacy
// handlers use, in the same order:
//   authenticate → rateLimit → attachTenant → idempotency → validate →
//   authorize → persist → (remember idempotent outcome)
//
// ARCHITECTURAL CONTRACT (PALS's LAW) — LLM OUTPUT IS UNVERIFIED BY DEFAULT.
// The request body is untrusted: it is parsed by the entity's Zod schema and
// rejected (422) on any mismatch before a row is written.

import { randomUUID } from "node:crypto";

import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { getTableColumns } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { currentDb, withCurrentTransaction, withTenant } from "../../generated/db.js";
import { ensureMatch, readIfMatch, writeETag } from "../../generated/middleware/concurrency.js";
import { countGatedWrite } from "../../generated/middleware/observability.js";
import {
  clauses,
  claims,
  claimRelationships,
  deduplicationResults,
  directions,
  entityEquivalences,
  evidence,
  facts,
  formalModels,
  justificationSets,
  obstructions,
  sessionAssessments,
  problems,
  propertyEquivalences,
  quotations,
  verifications,
  watchConditions,
  works,
} from "../../generated/db/schema.js";
import type { DomainError } from "../../generated/errors.js";
import { Errors } from "../errors/factories.js";
import { numericKeysOf, serializeRow as serializeRowShared } from "../route-helpers.js";
import { validationErrorFromRules, validationErrorFromZod } from "../errors/validation.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { CANONICALIZATION_METHOD, computeDedupKey } from "../../domain/dedup.js";
import {
  assertClaimDagAcyclic,
  assertClaimEvidenceConsistency,
  assertClaimVerificationConsistency,
  assertStableAtSessionBoundary,
  acceptableEvidenceTypesFor,
  allowedStrengthsFor,
  CLAIM_QUALITY_TRANSITIONS,
  clauseBackingProblem,
  claimStateErrors,
  claimTransitionErrors,
  defaultVerdictCritical,
  deriveEvidenceStrength,
  evidenceStrengthCapErrors,
  falsifierErrors,
  obstructionTriageErrors,
  frameConfidenceLevel,
  frameLifecycleLabel,
  isJudgmentVerdict,
  monitorWatches,
  normalizeClaimState,
  problemVerdictErrors,
  type ClauseStatus,
  type ClauseType,
  type ClaimRelationshipType,
  type EvidenceType,
  type FrameLifecycleLabel,
  type LifecyclePhase,
  type ProblemVerdict,
  type QualityStatus,
  type WatchEffect,
  type WatchStatus,
} from "../../domain/frame-core.js";
import { findSemanticMatch, type SemanticMatch } from "../../domain/semantic-dedup.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import {
  failOnConflict,
  hashBody,
  previousOutcome,
  principalScope,
  readKey,
  rememberOutcome,
} from "../../generated/middleware/idempotency.js";
import { authorize } from "../../generated/middleware/rbac.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, enforceTenant, withRequestTenant, type TenantContext } from "../../generated/middleware/tenant.js";
import { RUNTIME_CONFIG } from "../../generated/config.js";
import { decryptEntityPiiForResponse, encryptEntityPiiForStorage } from "../compliance/piiEncryption.js";
import { ENTITIES, type EntityDef } from "./entities.js";
import { recordSystemClaimMutation } from "../audit/system-audit.js";
import {
  backingClaims,
  deriveVerdictForProblem,
  recomputeProblemVerdict,
  recomputeVerdictsForClaims,
  solutionGatePresent,
} from "../frame/verdict.js";
import { assertReferencesExist } from "./references.js";
import type { DanglingAdvisoryReference } from "./references.js";

const ANY = (x: unknown) => x as any;
const FRAME_CHECKED = Symbol("frameChecked");
const DAG_CHECKED = Symbol("dagChecked");

type DriverError = { code: string; constraint?: unknown; detail?: unknown };

/**
 * The driver error carrying a Postgres SQLSTATE, wherever it sits in the
 * `cause` chain. drizzle-orm (≥0.44) wraps every driver error in a
 * DrizzleQueryError and keeps the original on `cause`, so reading `code` off
 * the thrown error never matched on real Postgres: every FK violation and
 * serialization failure the translators below exist for surfaced as a 500.
 * A SQLSTATE is five characters of [0-9A-Z], which no DomainError code
 * ("ER:REF") can be mistaken for.
 */
function driverErrorOf(error: unknown): DriverError | null {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current !== null && typeof current === "object"; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return current as DriverError;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

function isForeignKeyViolation(error: unknown): boolean {
  return driverErrorOf(error)?.code === "23503";
}

function parseForeignKeyDetail(detail: unknown): { field: string; value: string } | null {
  if (typeof detail !== "string") return null;
  const match = detail.match(/Key \(([^)]+)\)=\(([^)]+)\)/);
  if (!match) return null;
  const fields = match[1].split(",").map((field) => field.trim());
  const values = match[2].split(",").map((value) => value.trim());
  const idx = fields.findIndex((field) => field.endsWith("direction_id") || field.endsWith("id"));
  const field = fields[idx >= 0 ? idx : fields.length - 1] ?? "reference";
  const value = values[idx >= 0 ? idx : values.length - 1] ?? "unknown";
  return { field: field.replace(/_([a-z])/g, (_m, ch: string) => ch.toUpperCase()), value };
}

export function toReferenceNotFoundError(error: unknown): DomainError | null {
  if (!isForeignKeyViolation(error)) return null;
  const driverError = driverErrorOf(error) as DriverError;
  const constraint = String(driverError.constraint ?? "");
  const detail = parseForeignKeyDetail(driverError.detail);
  if (constraint.includes("direction")) {
    return Errors.referenceNotFound({
      field: detail?.field ?? "directionId",
      value: detail?.value ?? "unknown",
      target: "directions",
    });
  }
  return Errors.referenceNotFound({
    field: detail?.field ?? "reference",
    value: detail?.value ?? "unknown",
    target: constraint || "referenced resource",
  });
}

/**
 * ADR-0021: Postgres serialization outcomes are a CONCURRENCY verdict, not a
 * server fault. `40001` (serialization_failure) and `40P01` (deadlock_detected)
 * mean "another transaction won; re-read and try again" — exactly the existing
 * `version_conflict` contract (`retryable: true`, remediation `reread_retry`).
 *
 * Without this they surfaced as 500s, which tells an agent to give up on a
 * request that would succeed on the next attempt.
 */
const SERIALIZATION_CODES = new Set(["40001", "40P01"]);

function toSerializationConflict(error: unknown): DomainError | null {
  const code = driverErrorOf(error)?.code;
  if (code === undefined || !SERIALIZATION_CODES.has(code)) return null;
  return Errors.versionConflict(
    "this write lost a concurrency race inside the database (Postgres " + code + ") — "
      + "no change was applied; re-read the affected rows and retry",
  );
}

/** The refusal a persistence error stands for, or the error itself when it is
 *  not one this layer can name. */
export function translatePersistenceError(error: unknown): unknown {
  return toSerializationConflict(error) ?? toReferenceNotFoundError(error) ?? error;
}

function rethrowPersistenceError(error: unknown): never {
  throw translatePersistenceError(error);
}

/**
 * ADR-0021: the FRAME gates are read-then-write, and every request already runs
 * inside ONE transaction (`withTenant` → `db.transaction`). What was missing is
 * mutual exclusion: two transactions on the same problem each read the graph,
 * each find themselves legal, and each commit. The writes touch DIFFERENT rows,
 * so ADR-0020's row-level OCC cannot see it.
 *
 * Taking a row lock on the PROBLEM before the gate reads materializes the
 * conflict. The serialization domain is the problem because that is where the
 * invariants live (claim DAG, justification acyclicity, premise gates) — so
 * concurrent work on different problems is unaffected.
 *
 * Deliberately a lock rather than SERIALIZABLE isolation: this is deterministic
 * (the loser waits, then sees the truth and is refused on the merits) instead of
 * probabilistic (the loser is aborted and must retry). An epistemic ledger
 * should refuse for a reason it can name.
 */
async function lockProblemForGate(problemId: unknown): Promise<void> {
  if (typeof problemId !== "string" || problemId.length === 0) return;
  await currentDb().execute(sql`SELECT "id" FROM "problems" WHERE "id" = ${problemId} FOR UPDATE`);
}

/**
 * ADR-0022 (S6): the agent assertion counters, DERIVED from the claims the
 * agent authored rather than accepted as input.
 *
 * They were writable columns that nothing ever computed — a hand-typed number
 * standing where PURPOSE.md requires a derived one ("anything a person would be
 * tempted to type by hand is derived from the records beneath it, so it cannot
 * drift"). Under one agent nobody notices; under N, differential agent trust is
 * the entire point.
 *
 * The state sets are taken from the laws already in this file, not invented:
 * `VRF`/`DRV` are the evidence-backed positive states the Verification Law
 * gates (enforceClaimEvidenceLaw / enforceMinStrength); `RFT` is refuted;
 * quarantine is ADR-0014's mark for a claim held by an unresolved contradiction.
 *
 * `trustScore` is deliberately NOT derived here — see the entity's
 * serverReadFields. A score needs a weighting policy, and inventing one would
 * be the very defect this removes.
 */
const CONFIRMED_STATUSES = ["VRF", "DRV"] as const;

interface AgentCounters {
  totalAssertions: number;
  confirmedAssertions: number;
  refutedAssertions: number;
  disputedAssertions: number;
}

/** One grouped pass over the page's agents — never a query per row. */
async function deriveAgentCounters(agentIds: string[]): Promise<Map<string, AgentCounters>> {
  const counters = new Map<string, AgentCounters>();
  for (const id of agentIds) {
    counters.set(id, { totalAssertions: 0, confirmedAssertions: 0, refutedAssertions: 0, disputedAssertions: 0 });
  }
  if (agentIds.length === 0) return counters;

  const ct = ANY(claims);
  const rows = (await ANY(
    currentDb()
      .select({ agentId: ct.agentId, qualityStatus: ct.qualityStatus, quarantined: ct.quarantined })
      .from(claims),
  ).where(inArray(ct.agentId, agentIds))) as Array<{
    agentId: string;
    qualityStatus: string | null;
    quarantined: boolean | null;
  }>;

  for (const row of rows) {
    const entry = counters.get(String(row.agentId));
    if (!entry) continue;
    entry.totalAssertions += 1;
    if (CONFIRMED_STATUSES.includes(String(row.qualityStatus) as (typeof CONFIRMED_STATUSES)[number])) {
      entry.confirmedAssertions += 1;
    }
    if (String(row.qualityStatus) === "RFT") entry.refutedAssertions += 1;
    if (row.quarantined === true) entry.disputedAssertions += 1;
  }
  return counters;
}

/** Overlay the derived counters onto serialized Agent payloads. */
async function withAgentCounters(payloads: Record<string, unknown>[]): Promise<void> {
  const counters = await deriveAgentCounters(payloads.map((p) => String(p.id)));
  for (const payload of payloads) {
    const derived = counters.get(String(payload.id));
    if (!derived) continue;
    Object.assign(payload, derived);
    // Absent, not fabricated: the score needs a policy nobody has set.
    payload.trustScore = null;
  }
}

/**
 * Entities whose writes run a problem-scoped gate. Locking every write would
 * serialize a whole problem for invariants that write does not touch.
 */
const GATE_BEARING_ENTITIES: ReadonlySet<string> = new Set([
  "Claim",
  "ClaimRelationship",
  "JustificationSet",
  "Evidence",
]);

interface ColumnInfo {
  keys: Set<string>;
  hasCreatedAt: boolean;
  hasUpdatedAt: boolean;
  hasVersion: boolean;
  hasTenantId: boolean;
}

function columnInfo(entity: EntityDef): ColumnInfo {
  const keys = new Set(Object.keys(getTableColumns(entity.table)));
  return {
    keys,
    hasCreatedAt: keys.has("createdAt"),
    hasUpdatedAt: keys.has("updatedAt"),
    hasVersion: keys.has("version"),
    hasTenantId: keys.has("tenantId"),
  };
}

export const LIST_DEFAULT_LIMIT = 50;
export const LIST_MAX_LIMIT = 200;

/**
 * The query contract for `GET /<resource>` — strict, so a parameter the handler
 * cannot honour is a 422 rather than a silent drop.
 *
 * Field report (2026-08-13): `?problem_id=` was accepted and ignored on every
 * list route, so a problem-scoped read answered with tenant-wide rows and a
 * reader concluded another problem's records were misfiled under theirs. A
 * filter that narrows nothing is worse than no filter: it lies about scope.
 * `limit` was likewise clamped in silence while the published parameter
 * declares `maximum: 200`.
 *
 * `problem_id` is offered only where the table actually has the column, so the
 * served OpenAPI, the accepted query, and the emitted WHERE clause are one
 * surface (see listProblemScoped / injectOpenApi in register.ts).
 */
export function listQuerySchema(entity: EntityDef) {
  const shape: Record<string, z.ZodTypeAny> = {
    limit: z.coerce.number().int().min(1).max(LIST_MAX_LIMIT).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  };
  if (listProblemScoped(entity)) shape.problem_id = z.string().min(1).optional();
  return z.object(shape).strict();
}

/** Does this entity's table carry the `problemId` column the filter needs? */
export function listProblemScoped(entity: EntityDef): boolean {
  return "problemId" in getTableColumns(entity.table);
}

async function tenantFromParent(
  table: unknown,
  id: unknown,
  label: string,
): Promise<string> {
  if (typeof id !== "string" || id === "") {
    throw Errors.validationFailed(`${label} id is required for tenant stamping`);
  }
  const rows = await ANY(
    currentDb()
      .select({ tenantId: ANY(table).tenantId })
      .from(ANY(table)),
  ).where(eq(ANY(table).id, id)).limit(1);
  const tenantId = rows[0]?.tenantId;
  if (typeof tenantId !== "string" || tenantId === "") {
    throw Errors.referenceNotFound({ field: label, value: id, target: label });
  }
  return tenantId;
}

const REQUEST_TENANT_ENTITIES = new Set(["Problem", "Agent", "Work"]);
const PARENT_TENANT_SOURCES: Record<string, { table: unknown; field: string; label: string }> = {
  Verification: { table: claims, field: "claimId", label: "claimId" },
  ClaimResolution: { table: claims, field: "claimId", label: "claimId" },
  ClaimAuditLog: { table: claims, field: "claimId", label: "claimId" },
  Dispute: { table: claims, field: "claimId1", label: "claimId1" },
  FactRelationship: { table: facts, field: "factId1", label: "factId1" },
  ClauseStatusUpdate: { table: clauses, field: "clauseId", label: "clauseId" },
};

async function stampTenant(
  entity: EntityDef,
  row: Record<string, unknown>,
  tenant: TenantContext | undefined,
): Promise<void> {
  if (!tenant) throw Errors.forbidden("no tenant context");

  let tenantId: string | null = null;
  const parentSource = PARENT_TENANT_SOURCES[entity.name];
  if (REQUEST_TENANT_ENTITIES.has(entity.name)) {
    tenantId = tenant.tenantId;
  } else if (parentSource) {
    tenantId = await tenantFromParent(parentSource.table, row[parentSource.field], parentSource.label);
  } else if (typeof row.problemId === "string") {
    tenantId = await tenantFromParent(problems, row.problemId, "problemId");
  }

  row.tenantId = tenantId ?? tenant.tenantId;
  enforceTenant(row.tenantId as string, tenant);
}

function enforceRowTenant(
  row: Record<string, unknown>,
  tenant: TenantContext | undefined,
): void {
  if (!tenant) throw Errors.forbidden("no tenant context");
  if (typeof row.tenantId !== "string" || row.tenantId === "") {
    throw Errors.forbidden("missing tenant stamp");
  }
  enforceTenant(row.tenantId, tenant);
}

/** Persist one row to the deduplication audit trail (product-definition §7.1).
 *  The verdict has already been decided; this records *why*. */
async function writeDedupAudit(fields: DedupAuditFields): Promise<void> {
  await ANY(currentDb().insert(deduplicationResults)).values({
    id: randomUUID(),
    tenantId: fields.tenantId ?? null,
    sourceTable: fields.sourceTable,
    sourceId: fields.sourceId,
    targetId: fields.targetId,
    matchType: fields.matchType,
    confidence: fields.confidence ?? "1.00",
    checkedAt: new Date(),
    checkedByMethod: fields.checkedByMethod ?? CANONICALIZATION_METHOD,
    shaclViolation: false, // SHACL is Phase 1+ (not implemented)
    violationMessage: fields.violationMessage ?? null,
    humanReviewRequired: fields.humanReviewRequired,
    metadata: fields.metadata,
  });
}

/**
 * Audit rows that record why a write was REFUSED. They cannot be written in the
 * request transaction: the refusal rolls that transaction back and takes the
 * record with it. The gate registers the row against the error it throws, and
 * `withRefusalAudit` writes it after the rollback in a transaction of its own.
 *
 * A WeakMap, not a field on the error: the error is serialized to the client,
 * and the audit payload is not part of the refusal's contract.
 */
const refusalAudits = new WeakMap<object, DedupAuditFields>();

async function withRefusalAudit<T>(req: FastifyRequest, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const fields = typeof error === "object" && error !== null ? refusalAudits.get(error) : undefined;
    if (fields && req.tenant) {
      try {
        await withTenant(req.tenant.tenantId, req.tenant.role, () => writeDedupAudit(fields));
      } catch (auditError) {
        // The refusal is the outcome. Failing to record it must not replace it
        // (e.g. a target created in the same, now rolled-back, transaction).
        req.log.warn(
          { err: auditError, sourceTable: fields.sourceTable, targetId: fields.targetId },
          "dedup.refusal_audit_failed",
        );
      }
    }
    throw error;
  }
}

type DedupAuditFields = {
  sourceTable: string;
  sourceId: string;
  targetId: string | null;
  matchType: "no_match" | "exact_hash" | "entity_equivalence";
  humanReviewRequired: boolean;
  metadata: Record<string, unknown>;
  /** Defaults to 1.00 (exact hash / no match). Semantic matches pass the link confidence. */
  confidence?: string;
  /** Defaults to the hash method. Semantic matches identify their own method. */
  checkedByMethod?: string;
  violationMessage?: string | null;
  tenantId?: string | null;
};

async function emitDanglingAdvisoryReferences(
  entity: EntityDef,
  references: DanglingAdvisoryReference[],
  tenantId: string | null | undefined,
): Promise<void> {
  if (!references.length) return;
  await enqueueEvent(
    "DanglingAdvisoryReference",
    {
      entity: entity.name,
      resource: entity.resource,
      references,
    },
    tenantId ?? null,
  );
}

export const SEMANTIC_DEDUP_METHOD = "semantic_equivalence_v1" as const;

/**
 * FRAME Phase 1a semantic near-duplicate check, run AFTER the exact-hash gate
 * misses and the row is inserted. Compares the candidate's (subject, predicate)
 * against every other triple-bearing row in the same scope, under the curated
 * entity/property equivalence tables (transitive closure in the pure matcher).
 *
 * Returns the best match, or null. By design it NEVER throws and NEVER rejects:
 * a hit is recorded as a human-review flag, not a 409 (product-definition §2.1;
 * PALS's LAW — a curated, deterministic signal informs review, it does not gate
 * the write). Skipped entirely when the candidate carries no subject/predicate.
 */
async function semanticDedupCheck(
  entity: EntityDef,
  data: Record<string, unknown>,
  insertedId: string,
): Promise<SemanticMatch | null> {
  const cfg = entity.semanticDedup!;
  const subject = data[cfg.subjectField];
  const predicate = data[cfg.predicateField];
  if (typeof subject !== "string" || subject === "" || typeof predicate !== "string" || predicate === "") {
    return null;
  }
  const scopeVal = data[cfg.scopeField];
  const table = ANY(entity.table);

  const existing = await ANY(
    currentDb()
      .select({ id: table.id, subject: table[cfg.subjectField], predicate: table[cfg.predicateField] })
      .from(entity.table),
  ).where(and(eq(table[cfg.scopeField], scopeVal), ne(table.id, insertedId)));

  const eRows = await ANY(currentDb().select().from(entityEquivalences)).where(
    eq(entityEquivalences.problemId, scopeVal as string),
  );
  const pRows = await ANY(currentDb().select().from(propertyEquivalences)).where(
    eq(propertyEquivalences.problemId, scopeVal as string),
  );

  const num = (v: unknown): number | null => (v == null ? null : Number(v));
  const entityPairs = (eRows as Array<Record<string, unknown>>).map((r) => ({
    a: String(r.entityA),
    b: String(r.entityB),
    confidence: num(r.confidence),
  }));
  const propertyPairs = (pRows as Array<Record<string, unknown>>).map((r) => ({
    a: String(r.propertyA),
    b: String(r.propertyB),
    confidence: num(r.confidence),
  }));

  return findSemanticMatch(
    { subject, predicate },
    existing as Array<{ id: string; subject: string | null; predicate: string | null }>,
    entityPairs,
    propertyPairs,
  );
}

function applyFrameClaimState(data: Record<string, unknown>, existing?: Record<string, unknown>): void {
  const lifecycleStatus = (data.lifecycleStatus ?? existing?.lifecycleStatus) as FrameLifecycleLabel | undefined;
  const qualityStatus = (data.qualityStatus ??
    (data.lifecycleStatus != null && data.lifecyclePhase == null ? undefined : existing?.qualityStatus)) as QualityStatus | undefined;
  const lifecyclePhase = (data.lifecyclePhase ??
    (data.lifecycleStatus != null && data.qualityStatus == null ? undefined : existing?.lifecyclePhase)) as LifecyclePhase | undefined;
  const state = normalizeClaimState({ qualityStatus, lifecyclePhase, lifecycleStatus });
  const stateErrors = claimStateErrors(state);
  if (stateErrors.length) {
    throw validationErrorFromRules(stateErrors.join("; "), stateErrors, {
      path: "/qualityStatus",
      rule: "claim-state-legality",
      law: "ADR-0003:claim-state-legality",
      value: state.qualityStatus,
    });
  }

  // The explicit transition relation T:(State, Event) → State′ (ADR-0003):
  // creation is an entry, not a transition, so the matrix applies only when an
  // existing row is being moved.
  if (existing) {
    const from = {
      qualityStatus: existing.qualityStatus as QualityStatus,
      lifecyclePhase: existing.lifecyclePhase as LifecyclePhase,
    };
    const transitionErrors = claimTransitionErrors(from, state);
    if (transitionErrors.length) {
      // ADR-0003 §4 records this refusal as 422/ER:VAL, so the class is unchanged.
      // What changes is that the matrix now hands the agent its legal targets as
      // data instead of leaving them to be inferred from prose or a second call.
      // RFT is terminal — its correction is a NEW claim, so there is no move on
      // this row to instruct. Everything else that the matrix refuses has one
      // lawful path out, and `supersede_instead` names it.
      if (from.qualityStatus === "RFT") {
        throw validationErrorFromRules(transitionErrors.join("; "), transitionErrors, {
          path: "/qualityStatus",
          rule: "claim-transition-matrix",
          law: "ADR-0003:claim-transition-matrix",
          value: state.qualityStatus,
          allowed: [...CLAIM_QUALITY_TRANSITIONS[from.qualityStatus]],
          remediation: { action: "abandon" },
        });
      }
      throw Errors.supersessionRequired({
        message: transitionErrors.join("; "),
        claimId: String(existing.id),
        allowed: [...CLAIM_QUALITY_TRANSITIONS[from.qualityStatus]],
        value: state.qualityStatus,
      });
    }
  }

  const derivedLifecycle = frameLifecycleLabel(state);
  const derivedConfidence = frameConfidenceLevel(state.qualityStatus);
  if (data.lifecycleStatus != null && data.lifecycleStatus !== derivedLifecycle) {
    const message = `lifecycleStatus '${String(data.lifecycleStatus)}' is inconsistent with ${state.qualityStatus}/${state.lifecyclePhase}`;
    throw validationErrorFromRules(message, [message], {
      path: "/lifecycleStatus",
      rule: "lifecycle-status-derived",
      law: "ADR-0003:claim-state-legality",
      value: data.lifecycleStatus,
      allowed: [derivedLifecycle],
    });
  }
  if (data.qualityStatus != null && data.confidenceLevel != null && data.confidenceLevel !== derivedConfidence) {
    const message = `confidenceLevel '${String(data.confidenceLevel)}' is inconsistent with qualityStatus '${state.qualityStatus}'`;
    throw validationErrorFromRules(message, [message], {
      path: "/confidenceLevel",
      rule: "confidence-level-derived",
      law: "ADR-0003:claim-state-legality",
      value: data.confidenceLevel,
      allowed: [derivedConfidence],
    });
  }

  data.qualityStatus = state.qualityStatus;
  data.lifecyclePhase = state.lifecyclePhase;
  data.lifecycleStatus = derivedLifecycle;
  data.confidenceLevel = derivedConfidence;
}

async function enforceClaimEvidenceLaw(
  claimId: string,
  qualityStatus: QualityStatus,
  tx: any = currentDb(),
): Promise<void> {
  const rows = await ANY(tx.select({ evidenceType: evidence.evidenceType }).from(evidence)).where(eq(evidence.claimId, claimId));
  const evidenceErrors = assertClaimEvidenceConsistency(
    { qualityStatus },
    (rows as Array<{ evidenceType: EvidenceType }>).map((r) => ({ evidenceType: r.evidenceType })),
  );
  // Evidence is the prerequisite: report it first, so an agent following the
  // instructions reaches VRF in two steps instead of guessing which half failed.
  if (evidenceErrors.length) {
    throw Errors.addEvidenceRequired({
      message: evidenceErrors.join("; "),
      claimId,
      acceptableEvidenceTypes: acceptableEvidenceTypesFor(qualityStatus),
    });
  }
  const errors: string[] = [];
  // Verification-record clause (SURFACE_GAP_AUDIT §4.3): evidence proves the
  // claim CAN be verified; a passing Verification row proves someone DID.
  if (qualityStatus === "VRF") {
    const verificationRows = await ANY(tx.select({ result: verifications.result }).from(verifications)).where(
      eq(verifications.claimId, claimId),
    );
    errors.push(
      ...assertClaimVerificationConsistency(
        { qualityStatus },
        (verificationRows as Array<{ result: boolean }>).map((r) => ({ result: r.result === true })),
      ),
    );
  }
  if (errors.length) {
    throw Errors.verificationRecordRequired({ message: errors.join("; "), claimId });
  }
}

async function enforceClaimRelationshipDag(
  data: Record<string, unknown>,
  id: string,
  tx: any = currentDb(),
): Promise<void> {
  const rows = await ANY(tx.select().from(claimRelationships)).where(eq(claimRelationships.problemId, data.problemId as string));
  const rels = (rows as Array<Record<string, unknown>>)
    .filter((row) => row.id !== id)
    .map((row) => ({
      fromClaimId: String(row.fromClaimId),
      toClaimId: String(row.toClaimId),
      type: row.type as ClaimRelationshipType,
    }));
  rels.push({
    fromClaimId: String(data.fromClaimId),
    toClaimId: String(data.toClaimId),
    type: data.type as ClaimRelationshipType,
  });
  const errors = assertClaimDagAcyclic(rels);
  if (errors.length) {
    throw validationErrorFromRules(errors.join("; "), errors, {
      path: "/claimRelationships",
      rule: "claim-dag-acyclic",
      law: "C5",
      value: errors.join("; "),
      // There is no value to correct: the edge itself cannot exist.
      remediation: { action: "abandon" },
    });
  }
}

function applyClauseDefaults(data: Record<string, unknown>): void {
  data.status ??= "CS:UCK";
  if (data.verdictCritical == null) data.verdictCritical = defaultVerdictCritical(data.type as ClauseType);
}

/**
 * ADR-0035 write gate: a verdict-critical clause may be recorded CS:SAT only
 * while the claim it names is established.
 *
 * The verdict derivation already refuses to COUNT an unbacked CS:SAT
 * (`bindClausesToClaims`); this refuses to STORE one, so an agent learns at
 * write time what is missing instead of finding the verdict unmoved. The
 * derivation stays the authority: a claim demoted after this write still takes
 * the clause out of the count, because nothing here is cached.
 */
async function enforceClauseSatisfaction(clause: Record<string, unknown>, tx: any = currentDb()): Promise<void> {
  if (clause.status !== "CS:SAT" || clause.verdictCritical !== true) return;
  const claimId = clause.claimId == null || clause.claimId === "" ? null : String(clause.claimId);
  const [claim] = claimId ? await backingClaims([claimId], tx) : [];
  const reason = clauseBackingProblem({ claimId }, claim);
  if (reason === null) return;
  const options = {
    rule: "clause-satisfaction-unbacked",
    law: "FRAME:problem-verdict" as const,
    value: claimId ?? undefined,
  };
  switch (reason) {
    case "unbound":
      throw validationErrorFromRules(
        "a verdict-critical clause can be CS:SAT only when it names the claim that establishes it (claimId) — "
          + "an unbound status is authored, and the verdict would rest on nothing in the ledger (ADR-0035)",
        ["verdict-critical CS:SAT requires a bound claim"],
        { ...options, path: "/claimId", remediation: { action: "correct_field" } },
      );
    case "claim-missing":
      throw validationErrorFromRules(
        `the clause names claim ${claimId}, which does not exist — bind it to the claim that establishes it (ADR-0035)`,
        ["the bound claim must exist"],
        { ...options, path: "/claimId", remediation: { action: "correct_field" } },
      );
    case "claim-invalid":
      throw validationErrorFromRules(
        `claim ${claimId} is refuted or superseded and cannot establish this clause — bind the claim that replaced it, `
          + "or record the clause CS:VIO if it fails (ADR-0035)",
        ["the bound claim must not be refuted or superseded"],
        { ...options, path: "/claimId", remediation: { action: "correct_field" } },
      );
    case "claim-quarantined":
      throw validationErrorFromRules(
        `claim ${claimId} is quarantined by an unresolved contradiction and cannot establish this clause until it is resolved (ADR-0035)`,
        ["the bound claim must not be quarantined"],
        { ...options, path: "/status", remediation: { action: "resolve_conflict", claimIds: [String(claimId)] } },
      );
    case "claim-not-established":
      throw validationErrorFromRules(
        `claim ${claimId} is ${claim?.qualityStatus ?? "?"}x${claim?.lifecyclePhase ?? "?"}: a verdict-critical clause can be `
          + "CS:SAT only once its claim is VRF or DRV and active — establish the claim first (ADR-0035)",
        ["the bound claim must be VRF or DRV, phase ACT"],
        {
          ...options,
          path: "/status",
          remediation: {
            action: "add_evidence",
            claimId: String(claimId),
            acceptableEvidenceTypes: acceptableEvidenceTypesFor("VRF"),
          },
        },
      );
  }
}

/**
 * Count references that establish a problem is open (EPCL RULE V-7): works cited
 * by the problem, whether via a quotation (problem→work passage) or via a piece
 * of evidence that anchors to a work. Both are real, work-anchored citations.
 */
async function problemReferenceCount(problemId: string, tx: any): Promise<number> {
  const quoted = await ANY(tx.select({ id: quotations.id }).from(quotations)).where(
    eq(quotations.problemId, problemId),
  );
  const cited = await ANY(tx.select({ workId: evidence.workId }).from(evidence)).where(
    eq(evidence.problemId, problemId),
  );
  const citedWorks = (cited as Array<{ workId: string | null }>).filter(
    (r) => typeof r.workId === "string" && r.workId.length > 0,
  ).length;
  return (quoted as unknown[]).length + citedWorks;
}

/**
 * Gather the structured context the judgment-verdict gate needs. Each verdict
 * pulls only what its EPCL rule requires; everything is read from persisted rows
 * so the gate decides on stored evidence, never on the LLM's say-so (PALS's Law).
 */
async function gatherJudgmentVerdictContext(
  problemId: string,
  data: Record<string, unknown>,
  tx: any,
): Promise<Parameters<typeof problemVerdictErrors>[0]> {
  const verdict = data.problemVerdict as ProblemVerdict;
  if (verdict === "V:OPN") {
    return { problemVerdict: verdict, openReferenceCount: await problemReferenceCount(problemId, tx) };
  }
  if (verdict === "V:IMP") {
    // An impossibility theorem cited via a quotation that resolves to a work
    // naming its authors and year (EPCL RULE V-3/P-1; "folklore" is not provenance).
    const rows = await ANY(
      tx
        .select({
          authors: works.authorsFreeText,
          year: works.year,
          statement: quotations.body,
        })
        .from(quotations)
        .innerJoin(works, eq(quotations.workId, works.id)),
    ).where(eq(quotations.problemId, problemId));
    const cited = rows as Array<{ authors: string[] | null; year: number | null; statement: string | null }>;
    const best = cited.find((r) => (r.authors?.length ?? 0) > 0 && r.year != null && !!r.statement) ?? cited[0];
    return {
      problemVerdict: verdict,
      impossibilityProvenance: best
        ? {
            citedWork: true,
            authors: (best.authors?.length ?? 0) > 0,
            year: best.year != null,
            statement: typeof best.statement === "string" && best.statement.trim().length > 0,
          }
        : null,
    };
  }
  if (verdict === "V:ENC") {
    // A Proved existence proof — a FormalModel or a cited Work — whose stated
    // parameter range is asserted to cover the problem's (EPCL RULE V-9/VU-2).
    const fmRows = await ANY(
      tx
        .select({
          status: formalModels.status,
          parameterRange: formalModels.parameterRange,
          coversParameterRange: formalModels.coversParameterRange,
        })
        .from(formalModels),
    ).where(eq(formalModels.problemId, problemId));
    const fm = (fmRows as Array<{ status: string; parameterRange: string | null; coversParameterRange: boolean | null }>).find(
      (r) => r.status === "Proved" && !!r.parameterRange,
    );
    if (fm) {
      return {
        problemVerdict: verdict,
        existenceCoverage: {
          proofPresent: true,
          proofParameterRange: fm.parameterRange,
          problemParameterRange: data.parameterRange as string | null | undefined,
          coversParameterRange: fm.coversParameterRange,
          proofVerified: true,
        },
      };
    }
    const wkRows = await ANY(
      tx
        .select({
          parameterRange: works.parameterRange,
          coversParameterRange: works.coversParameterRange,
          peerReview: works.peerReview,
        })
        .from(quotations)
        .innerJoin(works, eq(quotations.workId, works.id)),
    ).where(eq(quotations.problemId, problemId));
    const wk = (
      wkRows as Array<{ parameterRange: string | null; coversParameterRange: boolean | null; peerReview: string | null }>
    ).find((r) => !!r.parameterRange);
    return {
      problemVerdict: verdict,
      existenceCoverage: wk
        ? {
            proofPresent: true,
            proofParameterRange: wk.parameterRange,
            problemParameterRange: data.parameterRange as string | null | undefined,
            coversParameterRange: wk.coversParameterRange,
            // a cited work counts as confirmable unless it is unpublished.
            proofVerified: wk.peerReview !== "unpublished",
          }
        : { proofPresent: false },
    };
  }
  return { problemVerdict: verdict };
}

/**
 * ADR-0008 write gate for obstructions: the pure type↔β / bipartite-shape
 * invariants (frame-core), plus the cross-row half of the bipartite law —
 * every defeat target must be a Blocking/Partial row (a bypass may not defeat
 * a bypass; with endpoint typing enforced, defeat cycles are structurally
 * impossible — RE-CRT v6.1).
 */
/**
 * ADR-0011 evidence discipline at write time: default the strength tier from
 * the evidence type; `measured` demands an environment binding; the lifecycle
 * is born valid, voiding demands an audit note + a server-side voidedAt stamp,
 * and voiding is terminal (a bad harness never quietly re-enters service —
 * new evidence supersedes it).
 */
function enforceEvidenceDiscipline(
  merged: Record<string, unknown>,
  existing: Record<string, unknown> | undefined,
): void {
  if (merged.strength === undefined && merged.evidenceType != null) {
    const derived = deriveEvidenceStrength(String(merged.evidenceType));
    if (derived) merged.strength = derived;
  }
  const capErrors = merged.evidenceType == null
    ? []
    : evidenceStrengthCapErrors(String(merged.evidenceType), merged.strength as string | null | undefined);
  if (capErrors.length) {
    throw validationErrorFromRules(
      `${capErrors.join("; ")} — strength is a property of how the evidence was obtained, and the type is what says how. `
        + "Record the evidence under the type that matches how it was obtained, or omit strength to take the type's tier (ADR-0035)",
      capErrors,
      {
        path: "/strength",
        rule: "evidence-strength-cap",
        law: "ADR-0011:evidence-strength",
        value: merged.strength,
        ...(deriveEvidenceStrength(String(merged.evidenceType)) == null
          ? {}
          : { allowed: allowedStrengthsFor(String(merged.evidenceType)) }),
        remediation: { action: "correct_field" },
      },
    );
  }
  if (merged.strength === "measured" && merged.environment == null) {
    throw validationErrorFromRules(
      "strength 'measured' requires an environment binding — a measurement is a fact about a host and a budget (VISION v2)",
      ["measured evidence requires environment"],
      { path: "/environment", rule: "evidence-strength-environment", law: "ADR-0011:evidence-strength" },
    );
  }
  const wasVoided = existing?.lifecycle === "voided";
  const willBeVoided = merged.lifecycle === "voided";
  if (wasVoided && !willBeVoided) {
    throw validationErrorFromRules(
      "voiding is terminal: a voided harness never re-enters service — record new evidence instead",
      ["voided evidence cannot return to valid"],
      { path: "/lifecycle", rule: "evidence-void-terminal", law: "ADR-0011:evidence-lifecycle", remediation: { action: "abandon" } },
    );
  }
  if (!wasVoided && willBeVoided) {
    if (merged.voidNote == null) {
      throw validationErrorFromRules(
        "voiding evidence requires a voidNote: what failed, when, discovered how (VISION v2 evidence lifecycle)",
        ["voidNote required to void evidence"],
        { path: "/voidNote", rule: "evidence-void-note-required", law: "ADR-0011:evidence-lifecycle" },
      );
    }
    merged.voidedAt = new Date();
  }
}

/**
 * ADR-0012: justification must be acyclic THROUGH sets and depends_on edges
 * combined — no claim may support itself by any chain (VISION v2 Order).
 * Self-membership is the degenerate cycle. Cheap to decide, so structural.
 */
/**
 * ADR-0013 "use forces disposition": when a justification-set write DECLARES
 * its acting frame session, every member must be 'accepted' in that session —
 * an unreviewed member cannot serve as a premise, and a contested member is
 * quarantined. The refusal names the members (that IS the review-queue
 * promotion). Session-less writes are ungated: the rule is session-relative.
 */
/**
 * ADR-0014: contradiction is an EVENT. Both parties are quarantined —
 * unusable as premises until resolved (scope repair first; see
 * /claim-relationships/{id}/resolve-conflict).
 */
const STRENGTH_RANK: Readonly<Record<string, number>> = { witnessed: 4, checked: 3, measured: 2, cited: 1 };

/** ADR-0014: a claim's declared evidence bar gates its verification. */

/**
 * ADR-0026 (A3): stamp how this row reached the database.
 *
 * The AUTHORITATIVE stamp is the `claims_stamp_write_path` trigger, which
 * overwrites this value from the transaction's `app.write_path` — an
 * application-level stamp alone would be advisory, since a writer that sets its
 * own provenance provides none.
 *
 * This exists because the trigger cannot: the pg-mem harness the unit suite runs
 * on supports neither triggers nor `current_setting`, so without it every test
 * would read `writePath` as null and the column's contract would be exercised
 * only by the Postgres integration suite. The two agree by construction on the
 * value ('api'), and in real Postgres the trigger wins on every row.
 */
function stampWritePath(entity: EntityDef, row: Record<string, unknown>): void {
  if (entity.name !== "Claim") return;
  row.writePath = "api";
}

async function enforceMinStrength(claimId: string, minStrength: string): Promise<void> {
  const et = ANY(evidence);
  const rows = (await ANY(
    currentDb().select({ strength: et.strength, lifecycle: et.lifecycle, supports: et.supports }).from(evidence),
  ).where(eq(et.claimId, claimId))) as Array<{ strength: string | null; lifecycle: string; supports: boolean }>;
  const best = Math.max(
    0,
    ...rows
      .filter((r) => r.supports === true && r.lifecycle !== "voided" && r.strength != null)
      .map((r) => STRENGTH_RANK[String(r.strength)] ?? 0),
  );
  const required = STRENGTH_RANK[minStrength] ?? 0;
  if (best < required) {
    throw Errors.strengthFloorNotMet({
      message: `this claim declares minStrength '${minStrength}' and its best valid supporting evidence does not meet it — verification refused (VISION v2: downstream consumers declare the minimum strength they require)`,
      claimId,
      minStrength,
    });
  }
}

async function raiseConflict(
  problemId: string,
  relationshipId: string,
  fromClaimId: string,
  toClaimId: string,
  tenantId: string | null,
): Promise<void> {
  const ct = ANY(claims);
  const before = (await ANY(currentDb().select({ id: ct.id, quarantined: ct.quarantined }).from(claims)).where(
    inArray(ct.id, [fromClaimId, toClaimId]),
  )) as Array<{ id: string; quarantined: boolean | null }>;
  await ANY(currentDb().update(claims))
    .set({ quarantined: true })
    .where(inArray(ANY(claims).id, [fromClaimId, toClaimId]));
  // ADR-0028 (A7): quarantine is epistemic state, and until now the system
  // imposed it silently. "Why is this claim held?" was unanswerable from the
  // audit log — the same hole ADR-0026 closed for the sweep's demotions.
  const raisedAt = new Date();
  for (const row of before) {
    if (row.quarantined) continue; // already held; nothing moved
    await recordSystemClaimMutation({
      claimId: String(row.id),
      tenantId,
      actor: "conflict",
      axis: "quarantine",
      law: "VISION:contradiction",
      previousQuarantined: row.quarantined ?? false,
      newQuarantined: true,
      reason: `contradiction raised (${relationshipId}): both parties are unusable as premises until it is resolved`,
      metadata: { problemId, relationshipId, counterparty: String(row.id) === fromClaimId ? toClaimId : fromClaimId },
      changedAt: raisedAt,
    });
  }
  await cascadeDirty(problemId, [fromClaimId, toClaimId]);
  await enqueueEvent(
    "ClaimConflictRaised",
    { problemId, relationshipId, claimIds: [fromClaimId, toClaimId] },
    tenantId,
  );
  // ADR-0035: a quarantined claim cannot back a clause; the verdict follows.
  await recomputeVerdictsForClaims([fromClaimId, toClaimId]);
}

/**
 * Quarantine is a property of the CLAIM, not of the acting session: ADR-0014
 * makes a quarantined claim "unusable as premises until resolved". It therefore
 * runs unconditionally — previously it sat behind the `frameSessionId != null`
 * guard, so omitting one optional field from the request body lifted the
 * quarantine entirely.
 */
async function enforceQuarantineGate(members: string[]): Promise<void> {
  if (members.length === 0) return;
  const ct = ANY(claims);
  const quarantinedRows = (await ANY(
    currentDb().select({ id: ct.id }).from(claims),
  ).where(and(inArray(ct.id, members), eq(ct.quarantined, true)))) as Array<{ id: string }>;
  if (quarantinedRows.length) {
    throw Errors.conflictQuarantined({
      message: `these members are quarantined by an unresolved conflict and cannot serve as premises: ${quarantinedRows.map((r) => r.id).join(", ")} (resolve the conflict first — scope repair before refutation)`,
      claimIds: quarantinedRows.map((r) => r.id),
    });
  }
}

/**
 * Use forces disposition (VISION v2), ADR-0021.
 *
 * This gate used to open with `if (frameSessionId == null) return` — session-
 * relative by definition, so a premise-bearing write that declared no session
 * was simply ungated. Under one operator that is self-discipline. With N agents
 * it is a hole: ONE agent omitting an optional field lifted the guarantee for
 * everyone, because the premise it leaned on had been disposed by nobody.
 *
 * A premise-bearing write must now name the session doing the leaning.
 */
async function enforceDispositionGate(members: string[], frameSessionId: unknown): Promise<void> {
  if (members.length === 0) return;
  if (frameSessionId == null || String(frameSessionId).length === 0) {
    throw Errors.sessionRequired({
      message:
        "use forces disposition (VISION v2): a write that leans on a claim must declare the acting "
        + "session in `frameSessionId`, and every premise must be 'accepted' in it — an undeclared "
        + "session is an undisposed premise",
      path: "/frameSessionId",
      claimIds: members,
    });
  }
  const at = ANY(sessionAssessments);
  const rows = (await ANY(
    currentDb().select({ claimId: at.claimId, disposition: at.disposition }).from(sessionAssessments),
  ).where(and(eq(at.frameSessionId, String(frameSessionId)), inArray(at.claimId, members)))) as Array<{
    claimId: string;
    disposition: string;
  }>;
  const accepted = new Set(rows.filter((r) => r.disposition === "accepted").map((r) => r.claimId));
  const blocked = members.filter((m) => !accepted.has(m));
  if (blocked.length) {
    throw Errors.dispositionRequired({
      message: `use forces disposition (VISION v2): these members are not 'accepted' in session ${String(frameSessionId)} and cannot serve as premises until reviewed: ${blocked.join(", ")}`,
      claimIds: blocked,
      frameSessionId: String(frameSessionId),
    });
  }
}

/** Both premise gates, in the order an agent should act on them. */
async function enforceUseGate(merged: Record<string, unknown>): Promise<void> {
  const members = Array.isArray(merged.members) ? (merged.members as string[]) : [];
  await enforceQuarantineGate(members);
  await enforceDispositionGate(members, merged.frameSessionId);
}

/**
 * A `depends_on` edge makes `toClaimId` a premise of `fromClaimId` — ADR-0012
 * derives an implicit justification set from exactly these edges, so the premise
 * gates must reach them. Other relationship types carry no justification:
 * `contradicts` in particular must stay open, since recording a contradiction
 * is how a quarantine is resolved.
 */
async function enforcePremiseGateForRelationship(merged: Record<string, unknown>): Promise<void> {
  if (merged.type !== "depends_on") return;
  const members = [String(merged.toClaimId)];
  await enforceQuarantineGate(members);
  await enforceDispositionGate(members, merged.frameSessionId);
}

/**
 * ADR-0013 dirty propagation: a change to a claim's evidence, sets, or state
 * marks the claim AND everything that justifies itself through it (reverse
 * reachability over justification sets ∪ depends_on) dirty. The sweep's
 * revalidation clears the flags.
 */
async function cascadeDirty(problemId: string, seedClaimIds: string[]): Promise<void> {
  if (seedClaimIds.length === 0) return;
  const jt = ANY(justificationSets);
  const setRows = (await ANY(currentDb().select({ claimId: jt.claimId, members: jt.members }).from(justificationSets)).where(
    eq(jt.problemId, problemId),
  )) as Array<{ claimId: string; members: unknown }>;
  const rt = ANY(claimRelationships);
  const relRows = (await ANY(currentDb().select({ fromClaimId: rt.fromClaimId, toClaimId: rt.toClaimId, type: rt.type }).from(claimRelationships)).where(
    eq(rt.problemId, problemId),
  )) as Array<{ fromClaimId: string; toClaimId: string; type: string }>;

  const dependents = new Map<string, string[]>();
  const addEdge = (member: string, dependent: string) => {
    const list = dependents.get(member) ?? [];
    list.push(dependent);
    dependents.set(member, list);
  };
  for (const row of setRows) {
    for (const member of (Array.isArray(row.members) ? row.members : []) as string[]) addEdge(member, row.claimId);
  }
  for (const rel of relRows) if (rel.type === "depends_on") addEdge(rel.toClaimId, rel.fromClaimId);

  const affected = new Set<string>(seedClaimIds);
  const stack = [...seedClaimIds];
  while (stack.length) {
    const node = stack.pop()!;
    for (const dependent of dependents.get(node) ?? []) {
      if (!affected.has(dependent)) {
        affected.add(dependent);
        stack.push(dependent);
      }
    }
  }
  const now = new Date();
  await ANY(currentDb().update(claims))
    .set({ dirty: true, dirtiedAt: now })
    .where(inArray(ANY(claims).id, [...affected]));
}

async function enforceJustificationAcyclicity(merged: Record<string, unknown>, setId: string): Promise<void> {
  const claimId = String(merged.claimId);
  const members = Array.isArray(merged.members) ? (merged.members as string[]) : [];
  if (members.includes(claimId)) {
    throw validationErrorFromRules(
      "a claim cannot be a member of its own justification set",
      ["self-justification is a cycle"],
      { path: "/members", rule: "justification-acyclic", law: "C5", remediation: { action: "abandon" } },
    );
  }
  const problemId = String(merged.problemId);
  const jt = ANY(justificationSets);
  const setRows = (await ANY(currentDb().select({ id: jt.id, claimId: jt.claimId, members: jt.members }).from(justificationSets)).where(
    eq(jt.problemId, problemId),
  )) as Array<{ id: string; claimId: string; members: unknown }>;
  const rt = ANY(claimRelationships);
  const relRows = (await ANY(currentDb().select({ fromClaimId: rt.fromClaimId, toClaimId: rt.toClaimId, type: rt.type }).from(claimRelationships)).where(
    eq(rt.problemId, problemId),
  )) as Array<{ fromClaimId: string; toClaimId: string; type: string }>;

  const adjacency = new Map<string, string[]>();
  const addEdge = (from: string, to: string) => {
    const list = adjacency.get(from) ?? [];
    list.push(to);
    adjacency.set(from, list);
  };
  for (const row of setRows) {
    if (row.id === setId) continue; // replaced by the merged version
    for (const member of (Array.isArray(row.members) ? row.members : []) as string[]) addEdge(row.claimId, member);
  }
  for (const rel of relRows) if (rel.type === "depends_on") addEdge(rel.fromClaimId, rel.toClaimId);
  for (const member of members) addEdge(claimId, member);

  // Cycle iff claimId is reachable from any member.
  const stack = [...members];
  const seen = new Set<string>();
  while (stack.length) {
    const node = stack.pop()!;
    if (node === claimId) {
      throw validationErrorFromRules(
        "justification cycle detected: a member of this set transitively justifies itself through the claim (VISION v2 Order — cycles are structurally unrepresentable)",
        ["justification sets ∪ depends_on must stay acyclic"],
        { path: "/members", rule: "justification-acyclic", law: "C5", remediation: { action: "abandon" } },
      );
    }
    if (seen.has(node)) continue;
    seen.add(node);
    for (const next of adjacency.get(node) ?? []) stack.push(next);
  }
}

async function enforceObstructionTriage(merged: Record<string, unknown>): Promise<void> {
  const errors = obstructionTriageErrors(merged as Parameters<typeof obstructionTriageErrors>[0]);
  if (errors.length) {
    throw validationErrorFromRules(errors.join("; "), errors, {
      rule: "obstruction-triage",
      law: "ADR-0008:grounded-obstruction-triage",
    });
  }
  const defeats = Array.isArray(merged.defeats) ? (merged.defeats as string[]) : [];
  if (defeats.length === 0) return;
  const t = ANY(obstructions);
  const rows = (await ANY(currentDb().select({ id: t.id, severity: t.severity }).from(obstructions)).where(
    inArray(t.id, defeats),
  )) as Array<{ id: string; severity: string }>;
  const bad = rows.filter((r) => r.severity !== "Blocking" && r.severity !== "Partial");
  if (bad.length) {
    const detail = bad.map((r) => `${r.id} (${r.severity})`).join(", ");
    throw validationErrorFromRules(
      `defeats may only target Blocking/Partial obstructions (bipartite defeat, RE-CRT v6.1): ${detail}`,
      [`invalid defeat targets: ${detail}`],
      { path: "/defeats", rule: "bipartite-defeat", law: "ADR-0008:grounded-obstruction-triage" },
    );
  }
}

async function enforceProblemVerdictLaw(
  problemId: string,
  data: Record<string, unknown>,
  tx: any = currentDb(),
): Promise<void> {
  const verdict = data.problemVerdict as ProblemVerdict | undefined;
  if (verdict === "V:SOL") {
    // ADR-0035: the same derivation the recompute uses — clauses bound to their
    // claims, and only a canaried trial's GT-3 record counted.
    const gt3Present = await solutionGatePresent(problemId, tx);
    const derived = await deriveVerdictForProblem(problemId, null, tx);
    const errors = problemVerdictErrors({
      problemVerdict: "V:SOL",
      verdictConfidence: derived.verdictConfidence,
      solInvalidated: derived.solInvalidated,
      gt3Present,
    });
    if (derived.unbacked.length) {
      errors.push(
        `${derived.unbacked.length} verdict-critical CS:SAT clause(s) are not backed by an established claim: `
          + derived.unbacked.map((u) => `${u.clauseId} (${u.reason})`).join(", "),
      );
    }
    if (errors.length) {
      throw validationErrorFromRules(errors.join("; "), errors, {
        path: "/problemVerdict",
        rule: "problem-verdict-law",
        law: "FRAME:problem-verdict",
      });
    }
    return;
  }
  if (isJudgmentVerdict(verdict)) {
    const ctx = await gatherJudgmentVerdictContext(problemId, data, tx);
    const errors = problemVerdictErrors(ctx);
    if (errors.length) {
      throw validationErrorFromRules(errors.join("; "), errors, {
        path: "/problemVerdict",
        rule: "problem-verdict-law",
        law: "FRAME:problem-verdict",
      });
    }
    return;
  }
  // V:RUV / V:UNA — always valid (EPCL RULE V-6); the gate returns no errors.
  const directErrors = problemVerdictErrors({
    problemVerdict: verdict,
    verdictConfidence: data.verdictConfidence as string | undefined,
  });
  if (directErrors.length) {
    throw validationErrorFromRules(directErrors.join("; "), directErrors, {
      path: "/problemVerdict",
      rule: "problem-verdict-law",
      law: "FRAME:problem-verdict",
    });
  }
}

/**
 * FRAME Phase 0 dedup gate for create. Computes the canonical form + hash of the
 * entity's text field and looks for an existing row with the same hash in the
 * same scope (e.g. problemId). On a hit it throws `duplicate_resource` (409)
 * naming the existing row, with an `exact_hash` audit row registered for
 * `withRefusalAudit` to write after the rollback. On a miss it
 * returns the dedup columns to stamp onto the new row; the caller writes the
 * `no_match` audit row after the insert (so sourceId references a real row).
 *
 * Hash-only by design — see src/domain/dedup.ts. Semantic (OWL/SHACL) matching
 * is Phase 1+ and is not represented here.
 */
async function dedupCreateGate(
  entity: EntityDef,
  data: Record<string, unknown>,
  candidateId: string,
  tenantId: string | null | undefined,
): Promise<Record<string, unknown>> {
  const cfg = entity.dedup!;
  const statement = String(data[cfg.textField] ?? "");
  const scopeVal = data[cfg.scopeField];
  const { canonicalForm, canonicalHashValue } = computeDedupKey(statement);

  const table = ANY(entity.table);
  const existing = await ANY(currentDb().select().from(entity.table))
    .where(and(eq(table[cfg.scopeField], scopeVal), eq(table.canonicalHashValue, canonicalHashValue)))
    .limit(1);

  if (existing.length) {
    const targetId = String(existing[0].id);
    const refusal = Errors.duplicateResource(
      `duplicate of ${entity.name} ${targetId}: identical canonical form within ${cfg.scopeField} '${String(
        scopeVal,
      )}' (canonical hash ${canonicalHashValue.slice(0, 12)}...)`,
      targetId,
    );
    // sourceId is the REFUSED candidate, which is never inserted; the tenant
    // stamp falls back to the target row (drizzle/0054). Written after the
    // request rolls back — see withRefusalAudit.
    refusalAudits.set(refusal, {
      sourceTable: entity.resource,
      sourceId: candidateId,
      targetId,
      matchType: "exact_hash",
      humanReviewRequired: false,
      metadata: { canonicalHashValue, [cfg.scopeField]: scopeVal },
      tenantId: tenantId ?? null,
    });
    throw refusal;
  }

  return {
    canonicalForm,
    canonicalHashValue,
    deduplicationConfidence: "1.00",
    deduplicatedAt: new Date(),
  };
}

/**
 * Apply a PATCH and, for entities with a `lifecycleAudit` config, append a
 * state-transition row to the audit table — atomically (product-definition
 * §6.2: "every state transition logged"). A transition (old state ≠ new state)
 * is rejected unless the request carried an explicit `changedByAgentId`:
 * provenance is declared, never inferred from the auth principal (Rule 2).
 *
 * Returns the updated row, or throws `not_found` (unknown id) / `validation_failed`
 * (transition without an actor). On any throw inside the transaction nothing is
 * written — the row update and its audit entry commit or roll back together.
 */
async function applyUpdate(
  entity: EntityDef,
  id: string,
  patch: Record<string, unknown>,
  control: { changedByAgentId?: unknown; changeReason?: unknown },
): Promise<Record<string, unknown>> {
  const table = ANY(entity.table);
  const idCol = table.id;
  const audit = entity.lifecycleAudit;
  if (
    entity.name === "Claim" &&
    !(FRAME_CHECKED in patch) &&
    (patch.qualityStatus !== undefined || patch.lifecyclePhase !== undefined || patch.lifecycleStatus !== undefined)
  ) {
    return withCurrentTransaction(async (tx) => {
      const existing = await ANY(tx.select().from(entity.table)).where(eq(idCol, id)).limit(1);
      if (!existing.length) throw Errors.notFound({ resource: entity.name, id });
      applyFrameClaimState(patch, existing[0] as Record<string, unknown>);
      await enforceClaimEvidenceLaw(id, patch.qualityStatus as QualityStatus, tx);
      (patch as any)[FRAME_CHECKED] = true;
      return applyUpdate(entity, id, patch, control);
    });
  }
  if (
    entity.name === "ClaimRelationship" &&
    !(DAG_CHECKED in patch) &&
    (patch.fromClaimId !== undefined || patch.toClaimId !== undefined || patch.type !== undefined)
  ) {
    return withCurrentTransaction(async (tx) => {
      const existing = await ANY(tx.select().from(entity.table)).where(eq(idCol, id)).limit(1);
      if (!existing.length) throw Errors.notFound({ resource: entity.name, id });
      const next = { ...(existing[0] as Record<string, unknown>), ...patch };
      await enforcePremiseGateForRelationship(next);
      // ADR-0021: recorded on depends_on, never on contradicts (see the create path).
      if (next.type !== "depends_on") {
        delete next.frameSessionId;
        delete (patch as Record<string, unknown>).frameSessionId;
      }
      await enforceClaimRelationshipDag(next, id, tx);
      (patch as any)[DAG_CHECKED] = true;
      const updated = await ANY(tx.update(entity.table)).set(patch).where(eq(idCol, id)).returning();
      return updated[0];
    });
  }
  if (
    entity.name === "Problem" &&
    (patch.problemVerdict !== undefined || patch.verdictConfidence !== undefined || patch.verdictBasis !== undefined)
  ) {
    return withCurrentTransaction(async (tx) => {
      const existing = await ANY(tx.select().from(entity.table)).where(eq(idCol, id)).limit(1);
      if (!existing.length) throw Errors.notFound({ resource: entity.name, id });
      await enforceProblemVerdictLaw(id, { ...(existing[0] as Record<string, unknown>), ...patch }, tx);
      const updated = await ANY(tx.update(entity.table)).set(patch).where(eq(idCol, id)).returning();
      const previousVerdict = (existing[0] as Record<string, unknown>).problemVerdict ?? null;
      const nextVerdict = (updated[0] as Record<string, unknown>).problemVerdict ?? null;
      if (patch.problemVerdict !== undefined && nextVerdict !== previousVerdict) {
        await enqueueEvent(
          "ProblemVerdictChanged",
          {
            problemId: id,
            previousVerdict,
            problemVerdict: nextVerdict,
            verdictBasis: (updated[0] as Record<string, unknown>).verdictBasis ?? null,
            trigger: "patch",
          },
          ((existing[0] as Record<string, unknown>).tenantId ?? null) as string | null,
          tx,
        );
      }
      return updated[0];
    });
  }
  if (
    entity.name === "FrameSession" &&
    ((patch.terminationReason !== undefined && patch.terminationReason !== null) ||
      (patch.verdict !== undefined && patch.verdict !== null))
  ) {
    // Session-boundary stability law: closing a frame session (recording a
    // verdict or termination reason) is a session boundary — no claim of the
    // problem may cross it in a transient VRFxCTD state.
    return withCurrentTransaction(async (tx) => {
      const existing = await ANY(tx.select().from(entity.table)).where(eq(idCol, id)).limit(1);
      if (!existing.length) throw Errors.notFound({ resource: entity.name, id });
      await enforceSessionBoundaryLaw((existing[0] as Record<string, unknown>).problemId as string, tx);
      const updated = await ANY(tx.update(entity.table)).set(patch).where(eq(idCol, id)).returning();
      return updated[0];
    });
  }

  // No audit configured, or the PATCH does not touch the state field → plain update.
  if (!audit || patch[audit.stateField] === undefined) {
    const updated = await ANY(currentDb().update(entity.table)).set(patch).where(eq(idCol, id)).returning();
    if (!updated.length) throw Errors.notFound({ resource: entity.name, id });
    return updated[0];
  }

  return withCurrentTransaction(async (tx) => {
    const existing = await ANY(tx.select().from(entity.table)).where(eq(idCol, id)).limit(1);
    if (!existing.length) throw Errors.notFound({ resource: entity.name, id });

    const previousState = existing[0][audit.stateField] ?? null;
    const newState = patch[audit.stateField];
    const transitions = previousState !== newState;

    if (transitions && (control.changedByAgentId == null || control.changedByAgentId === "")) {
      const message = `changing ${audit.stateField} requires an explicit changedByAgentId (state-transition provenance is not inferred)`;
      throw validationErrorFromRules(message, [message], {
        path: "/changedByAgentId",
        rule: "transition-provenance-required",
        law: "ADR-0003:transition-provenance",
      });
    }

    const updated = await ANY(tx.update(entity.table)).set(patch).where(eq(idCol, id)).returning();

    if (transitions) {
      await ANY(tx.insert(audit.auditTable)).values({
        id: randomUUID(),
        tenantId: (existing[0] as Record<string, unknown>).tenantId ?? null,
        [audit.refField]: id,
        previousState,
        newState,
        changedByAgentId: control.changedByAgentId,
        changedAt: new Date(),
        reason: control.changeReason ?? null,
        metadata: null,
      });
      // Domain-semantic transition event (SURFACE_GAP_AUDIT §4.4) — the
      // CRUD-grain `<Entity>Updated` event says the row changed; this one says
      // the LIFECYCLE moved, with the transition's provenance in the payload.
      await enqueueEvent(
        `${entity.name}Transitioned`,
        {
          [audit.refField]: id,
          previousState,
          newState,
          changedByAgentId: control.changedByAgentId,
          reason: control.changeReason ?? null,
        },
        ((existing[0] as Record<string, unknown>).tenantId ?? null) as string | null,
        tx,
      );
    }
    return updated[0];
  });
}

/** Reject a session close while any claim of the problem is in a transient
 *  (VRFxCTD) state — assertStableAtSessionBoundary wired to the API boundary. */
async function enforceSessionBoundaryLaw(problemId: string, tx: any = currentDb()): Promise<void> {
  const rows = await ANY(
    tx.select({ id: claims.id, qualityStatus: claims.qualityStatus, lifecyclePhase: claims.lifecyclePhase }).from(claims),
  ).where(eq(claims.problemId, problemId));
  const errors = assertStableAtSessionBoundary(
    rows as Array<{ id: string; qualityStatus: QualityStatus; lifecyclePhase: LifecyclePhase }>,
  );
  if (errors.length) {
    throw validationErrorFromRules(errors.join("; "), errors, {
      path: "/terminationReason",
      rule: "session-boundary-stability",
      law: "FRAME:session-boundary",
    });
  }
}

/** The applied/rejected summary an Observation create returns and the
 *  WatchTriggered event records. */
export interface WatchFiring {
  watchId: string;
  effect: WatchEffect;
  triggered: boolean;
  watchStatus: WatchStatus;
  applied: Array<Record<string, unknown>>;
  rejected: Array<Record<string, unknown>>;
}

/**
 * Fire a watch from a just-persisted observation (SURFACE_GAP_AUDIT §4.1).
 * Deterministic per `monitorWatches`; runs inside the observation's insert
 * transaction so the observation, the watch flip, the deltas, and the
 * WatchTriggered event commit or roll back together. A verdict-moving effect
 * goes through `enforceProblemVerdictLaw` — an effect the law rejects is
 * recorded as rejected, never silently applied and never silently dropped.
 */
async function fireWatch(
  watch: Record<string, unknown>,
  observation: Record<string, unknown>,
  tx: any,
): Promise<WatchFiring> {
  const watchId = String(watch.id);
  const effect = watch.effect as WatchEffect;
  const problemId = String(watch.problemId);
  const currentStatus = (watch.status ?? "pending") as WatchStatus;
  if (currentStatus === "dismissed") {
    return { watchId, effect, triggered: false, watchStatus: "dismissed", applied: [], rejected: [] };
  }

  const evidenceType = observation.evidenceType as EvidenceType;
  const affects = (watch.affects ?? {}) as { directionId?: string | null; claimId?: string | null; factId?: string | null };
  const monitor = monitorWatches({
    watches: [
      {
        id: watchId,
        effect,
        status: currentStatus,
        affects,
        resultingStatus: (watch.resultingStatus ?? null) as string | null,
      },
    ],
    observations: [{ id: String(observation.id), watchId, evidenceType }],
  });
  if (monitor.triggered.length === 0) {
    return { watchId, effect, triggered: false, watchStatus: currentStatus, applied: [], rejected: [] };
  }

  const applied: Array<Record<string, unknown>> = [];
  const rejected: Array<Record<string, unknown>> = [];
  const now = new Date();

  await ANY(tx.update(watchConditions))
    .set({ status: "triggered", evidenceTypeWhenTriggered: evidenceType, updatedAt: now, version: sql`${watchConditions.version} + 1` })
    .where(eq(watchConditions.id, watchId));

  for (const delta of monitor.frontierDeltas) {
    const updatedDirection = await ANY(tx.update(directions))
      .set({ status: delta.status, updatedAt: now, version: sql`${directions.version} + 1` })
      .where(and(eq(directions.problemId, problemId), eq(directions.directionId, delta.directionId)))
      .returning();
    if ((updatedDirection as unknown[]).length) {
      applied.push({ type: "direction", id: delta.directionId, status: delta.status, basis: delta.basis });
    } else {
      rejected.push({ type: "direction", id: delta.directionId, reason: `direction ${delta.directionId} not found for problem ${problemId}` });
    }
  }

  for (const delta of monitor.factDeltas) {
    const patch = delta.refuted
      ? { truthValue: "false", updatedAt: now, version: sql`${facts.version} + 1` }
      : { provisional: false, updatedAt: now, version: sql`${facts.version} + 1` };
    const updatedFact = await ANY(tx.update(facts)).set(patch).where(eq(facts.id, delta.factId)).returning();
    if ((updatedFact as unknown[]).length) {
      applied.push({ type: "fact", id: delta.factId, ...(delta.refuted ? { truthValue: "false" } : { provisional: false }) });
    } else {
      rejected.push({ type: "fact", id: delta.factId, reason: `fact ${delta.factId} not found` });
    }
  }

  for (const delta of monitor.verdictDeltas) {
    try {
      await enforceProblemVerdictLaw(problemId, { problemVerdict: delta.verdict }, tx);
      const prev = await ANY(tx.select({ verdict: problems.problemVerdict, tenantId: problems.tenantId }).from(problems))
        .where(eq(problems.id, problemId))
        .limit(1);
      const derived = await deriveVerdictForProblem(problemId, null, tx);
      await ANY(tx.update(problems))
        .set({
          problemVerdict: delta.verdict,
          verdictConfidence: derived.verdictConfidence.toFixed(2),
          verdictBasis: `watch:${watchId}`,
          updatedAt: now,
          version: sql`${problems.version} + 1`,
        })
        .where(eq(problems.id, problemId));
      applied.push({ type: "problem-verdict", id: problemId, problemVerdict: delta.verdict });
      if (prev[0]?.verdict !== delta.verdict) {
        await enqueueEvent(
          "ProblemVerdictChanged",
          {
            problemId,
            previousVerdict: prev[0]?.verdict ?? null,
            problemVerdict: delta.verdict,
            verdictBasis: `watch:${watchId}`,
            trigger: "watch",
          },
          (prev[0]?.tenantId ?? null) as string | null,
          tx,
        );
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      rejected.push({ type: "problem-verdict", id: problemId, verdict: delta.verdict, reason });
    }
  }

  await enqueueEvent(
    "WatchTriggered",
    {
      watchId,
      observationId: String(observation.id),
      problemId,
      effect,
      evidenceType,
      applied,
      rejected,
    },
    (watch.tenantId ?? null) as string | null,
    tx,
  );

  return { watchId, effect, triggered: true, watchStatus: "triggered", applied, rejected };
}

/** Authenticate, rate-limit, and attach the tenant before entering withRequestTenant. */
async function requestPreamble(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  await authenticate(req, APPLICATION_AUTH_SCHEMES);
  rateLimit(req, reply);
  attachTenant(req);
}

/** Run the standard write-side preamble inside a tenant-bound transaction. */
async function writePreamble(
  req: FastifyRequest,
  reply: FastifyReply,
  op: string,
): Promise<{ idem?: string; idemScope: string; bodyHash: string; replay?: unknown }> {
  const idem = readKey(req);
  const idemScope = principalScope(req);
  const bodyHash = idem ? hashBody(req.body) : "";
  if (idem) {
    const prev = await previousOutcome(req.tenant!.tenantId, idemScope, idem);
    if (prev) {
      failOnConflict(prev, bodyHash, "idempotency_conflict");
      reply.code(prev.status);
      return { idem, idemScope, bodyHash, replay: prev.body };
    }
  }
  authorize(req, op);
  return { idem, idemScope, bodyHash };
}

function readPreamble(_req: FastifyRequest, _reply: FastifyReply, op: string): void {
  authorize(_req, op);
}

function requestRoute(req: FastifyRequest): string {
  const routeUrl = (req.routeOptions as { url?: unknown } | undefined)?.url;
  if (typeof routeUrl === "string" && routeUrl.length > 0) return routeUrl;
  const routerPath = (req as { routerPath?: unknown }).routerPath;
  if (typeof routerPath === "string" && routerPath.length > 0) return routerPath;
  return req.url.split("?")[0] || "unknown";
}

async function recordApiCallUsage(
  req: FastifyRequest,
  entity: EntityDef,
  action: "Create" | "List" | "Get" | "Update" | "Delete",
  status: number,
  principalScopeValue = principalScope(req),
): Promise<void> {
  await enqueueEvent(
    "ApiCallUsageRecorded",
    {
      operation: `${action}${entity.name}`,
      entity: entity.name,
      resource: entity.resource,
      method: req.method,
      route: requestRoute(req),
      status,
      principalScope: principalScopeValue,
      apiKeyId: req.auth?.apiKeyId ?? null,
    },
    req.tenant?.tenantId ?? req.auth?.tenantId ?? null,
    currentDb(),
  );
}

export interface CrudHandlers {
  create: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  list: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  get: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  update: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  remove: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
}

/**
 * RFC 7232 precondition for a row-versioned resource.
 *
 *   absent      → undefined; an unconditional write stays legitimate, which is
 *                 the documented contract of readIfMatch and the reason this
 *                 change does not break callers that never sent the header.
 *   malformed   → 412 from readIfMatch (never silently ignored).
 *   versionless → 412 here. A precondition the server cannot evaluate must not
 *                 pass by default; passing it would be the same silent bypass
 *                 this whole step exists to remove.
 */
function readPrecondition(req: FastifyRequest, hasVersion: boolean): number | undefined {
  const ifMatch = readIfMatch(req);
  if (ifMatch !== undefined && !hasVersion) {
    throw Errors.preconditionFailed(
      "If-Match was supplied but this resource carries no row version, so the precondition cannot be evaluated. Retry without If-Match.",
    );
  }
  return ifMatch;
}

/** Row version as a number, for ETag emission and If-Match comparison. */
function rowVersion(row: Record<string, unknown>): number {
  return Number(row.version);
}

export function makeCrudHandlers(entity: EntityDef): CrudHandlers {
  const cols = columnInfo(entity);
  const table = entity.table;
  const idCol = ANY(table).id;
  const listQuery = listQuerySchema(entity);
  // pg numeric columns arrive as strings; the wire contract says number (CONTENT-03).
  const numericKeys = numericKeysOf(table);
  const serializeRow = (row: Record<string, unknown>) => serializeRowShared(row, numericKeys);

  return {
    async create(req, reply) {
      await requestPreamble(req, reply);
      return withRefusalAudit(req, () => withRequestTenant(req, async () => {
      const pre = await writePreamble(req, reply, `Create${entity.name}`);
      if (pre.replay !== undefined) {
        await recordApiCallUsage(req, entity, "Create", reply.statusCode, pre.idemScope);
        return pre.replay;
      }

      const parsed = entity.create.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw validationErrorFromZod(parsed.error);
      }
      const now = new Date();
      const id = randomUUID();
      const data = parsed.data as Record<string, unknown>;
      if (entity.name === "Claim") applyFrameClaimState(data);
      if (entity.name === "Clause") {
        applyClauseDefaults(data);
        await enforceClauseSatisfaction(data);
      }
      if (entity.name === "Problem" && data.problemVerdict !== undefined) await enforceProblemVerdictLaw(id, data);
      // ADR-0021: hold the problem before any gate READS it, so a concurrent
      // writer cannot slip a conflicting row in between the check and the write.
      // ADR-0024: mark the attempt so the error boundary can count the refused
      // side; the allowed side is counted below, once persistence succeeds.
      if (GATE_BEARING_ENTITIES.has(entity.name)) {
        (req as { __gatedEntity?: string }).__gatedEntity = entity.name;
        await lockProblemForGate(data.problemId);
      }
      if (entity.name === "ClaimRelationship") {
        await enforcePremiseGateForRelationship(data);
        // ADR-0021: the acting session is now RECORDED on a depends_on edge.
        // `contradicts` is ungated by design and carries no premise, so it
        // stores none — a session there would imply a review that never happened.
        if (data.type !== "depends_on") delete data.frameSessionId;
        await enforceClaimRelationshipDag(data, id);
      }
      if (entity.name === "Obstruction") await enforceObstructionTriage(data);
      if (entity.name === "JustificationSet") {
        await enforceUseGate(data);
        await enforceJustificationAcyclicity(data, id);
      }
      if (entity.name === "Claim") {
        const fErrors = falsifierErrors(String(data.statement ?? ""), data.falsifier as string | undefined);
        if (fErrors.length) throw validationErrorFromRules(fErrors.join("; "), fErrors, {
          path: "/falsifier",
          rule: "falsifier-admission",
          law: "ADR-0011:falsifier-admission",
        });
      }
      if (entity.name === "Evidence") enforceEvidenceDiscipline(data, undefined);
      if (entity.name === "Claim" && ["VRF", "RFT", "DRV"].includes(String(data.qualityStatus))) {
        await enforceClaimEvidenceLaw(id, data.qualityStatus as QualityStatus);
      }
      if (entity.name === "FrameSession" && (data.terminationReason != null || data.verdict != null)) {
        // A session created already-closed is still a session boundary.
        await enforceSessionBoundaryLaw(data.problemId as string);
      }
      const advisoryReferences = await assertReferencesExist(entity, data, currentDb(), ENTITIES);

      // Composite natural key (EntityDef.uniqueBy): refuse a create matching an
      // existing row on all key fields. The schema's unique index backs this on
      // real postgres; the check here also covers the pg-mem harness and yields
      // a proper duplicate envelope instead of a raw 23505.
      if (entity.uniqueBy) {
        const t = ANY(table);
        // ONE where() over and(...): a second .where() call replaces the first,
        // which once reduced this composite key to its last field.
        const clash = await ANY(currentDb().select({ id: t.id }).from(table))
          .where(and(...entity.uniqueBy.map((field) => eq(t[field], data[field]))))
          .limit(1);
        if (clash.length) {
          throw Errors.duplicateResource(
            `${entity.name} already exists for (${entity.uniqueBy.map((f) => `${f}=${String(data[f])}`).join(", ")})`,
            String((clash[0] as Record<string, unknown>).id),
          );
        }
      }

      // FRAME Phase 0: reject an exact canonical-hash duplicate within scope
      // before the row is written; stamp the dedup columns onto the row on a miss.
      const dedupCols = entity.dedup ? await dedupCreateGate(entity, data, id, req.tenant?.tenantId) : {};

      const storageData = encryptEntityPiiForStorage(entity.name, data);
      const row: Record<string, unknown> = { id, ...storageData, ...dedupCols };
      if (cols.hasCreatedAt && row.createdAt === undefined) row.createdAt = now;
      if (cols.hasUpdatedAt && row.updatedAt === undefined) row.updatedAt = now;
      if (cols.hasVersion && row.version === undefined) row.version = 1;
      if (cols.hasTenantId) await stampTenant(entity, row, req.tenant);
      stampWritePath(entity, row);

      let inserted: Array<Record<string, unknown>>;
      let watchFiring: WatchFiring | null = null;
      try {
        if (entity.name === "Clause") {
          inserted = await withCurrentTransaction(async (tx) => {
            const rows = await ANY(tx.insert(table)).values(row).returning();
            await recomputeProblemVerdict(data.problemId as string, tx);
            return rows;
          });
        } else if (entity.name === "ClauseStatusUpdate") {
          inserted = await withCurrentTransaction(async (tx) => {
            const existing = await ANY(tx.select().from(clauses)).where(eq(clauses.id, data.clauseId as string)).limit(1);
            if (!existing.length) throw Errors.notFound({ resource: "Clause", id: data.clauseId as string, path: "/clauseId" });
            await enforceClauseSatisfaction({ ...(existing[0] as Record<string, unknown>), status: data.status }, tx);
            data.previousStatus = (existing[0] as Record<string, unknown>).status;
            row.previousStatus = data.previousStatus;
            const rows = await ANY(tx.insert(table)).values(row).returning();
            await ANY(tx.update(clauses))
              .set({
                status: data.status as ClauseStatus,
                evidence: data.evidence ?? (existing[0] as Record<string, unknown>).evidence ?? null,
                updatedAt: now,
                version: sql`${clauses.version} + 1`,
              })
              .where(eq(clauses.id, data.clauseId as string));
            await recomputeProblemVerdict((existing[0] as Record<string, unknown>).problemId as string, tx);
            return rows;
          });
        } else if (entity.name === "Observation") {
          // SURFACE_GAP_AUDIT §4.1 — an Observation FIRES its watch, atomically
          // with its own insert: watch → triggered, effect deltas applied (or
          // lawfully rejected), WatchTriggered event enqueued in the same tx.
          const outcome = await withCurrentTransaction(async (tx) => {
            const rows = await ANY(tx.insert(table)).values(row).returning();
            const watchRows = await ANY(tx.select().from(watchConditions))
              .where(eq(watchConditions.id, data.watchId as string))
              .limit(1);
            if (!watchRows.length) throw Errors.notFound({ resource: "WatchCondition", id: data.watchId as string, path: "/watchId" });
            const firing = await fireWatch(watchRows[0] as Record<string, unknown>, rows[0] as Record<string, unknown>, tx);
            return { rows, firing };
          });
          inserted = outcome.rows;
          watchFiring = outcome.firing;
        } else {
          inserted = await ANY(currentDb().insert(table)).values(row).returning();
        }
      } catch (error) {
        rethrowPersistenceError(error);
      }
      if (entity.dedup) {
        // Exact hash already missed (else we'd have 409'd). Now the FRAME
        // Phase 1a semantic tier: a curated-equivalence match is recorded as a
        // human-review flag — the row stays accepted (never a hard reject).
        const match = entity.semanticDedup ? await semanticDedupCheck(entity, data, id) : null;
        if (match) {
          const conf = match.confidence.toFixed(2);
          await writeDedupAudit({
            sourceTable: entity.resource,
            sourceId: id,
            targetId: match.targetId,
            matchType: "entity_equivalence",
            confidence: conf,
            checkedByMethod: SEMANTIC_DEDUP_METHOD,
            humanReviewRequired: true,
            violationMessage:
              `potential duplicate of ${entity.name} ${match.targetId} via curated equivalence ` +
              `(entity ${match.viaEntityEquivalence ? "≈" : "="}, property ${match.viaPropertyEquivalence ? "≈" : "="}); ` +
              `confidence ${conf} — human review required`,
            metadata: {
              canonicalHashValue: dedupCols.canonicalHashValue,
              subject: data[entity.semanticDedup!.subjectField] ?? null,
              predicate: data[entity.semanticDedup!.predicateField] ?? null,
              viaEntityEquivalence: match.viaEntityEquivalence,
              viaPropertyEquivalence: match.viaPropertyEquivalence,
            },
            tenantId: req.tenant?.tenantId ?? null,
          });
        } else {
          await writeDedupAudit({
            sourceTable: entity.resource,
            sourceId: id,
            targetId: null,
            matchType: "no_match",
            humanReviewRequired: false,
            metadata: { canonicalHashValue: dedupCols.canonicalHashValue },
            tenantId: req.tenant?.tenantId ?? null,
          });
        }
      }
      if (entity.name === "Evidence" || entity.name === "JustificationSet") {
        await cascadeDirty(String(data.problemId), [String(data.claimId)]);
      }
      if (entity.name === "ClaimRelationship" && data.type === "contradicts") {
        await raiseConflict(
          String(data.problemId),
          String(inserted[0].id),
          String(data.fromClaimId),
          String(data.toClaimId),
          req.tenant?.tenantId ?? null,
        );
      }
      const payload = decryptEntityPiiForResponse(entity.name, serializeRow(inserted[0]));
      // The uniform row payload feeds the CRUD-grain event; the HTTP response
      // additionally carries the firing summary for Observation creates.
      const responseBody = watchFiring ? { ...payload, firing: watchFiring } : payload;
      await emitDanglingAdvisoryReferences(entity, advisoryReferences, req.tenant?.tenantId);
      await enqueueEvent(`${entity.name}Created`, payload, req.tenant?.tenantId ?? null);
      if (cols.hasVersion) writeETag(reply, rowVersion(inserted[0] as Record<string, unknown>));
      if (GATE_BEARING_ENTITIES.has(entity.name)) countGatedWrite(entity.name, "allowed");
      reply.code(201);
      await recordApiCallUsage(req, entity, "Create", 201, pre.idemScope);
      if (pre.idem) {
        await rememberOutcome(
          req.tenant!.tenantId,
          pre.idemScope,
          pre.idem,
          RUNTIME_CONFIG.idempotencyTtlS,
          responseBody,
          201,
          pre.bodyHash,
        );
      }
      return responseBody;
      }));
    },

    async list(req, reply) {
      await requestPreamble(req, reply);
      return withRequestTenant(req, async () => {
      await readPreamble(req, reply, `List${entity.name}`);
      const parsedQuery = listQuery.safeParse(req.query ?? {});
      if (!parsedQuery.success) throw validationErrorFromZod(parsedQuery.error);
      const { limit = LIST_DEFAULT_LIMIT, offset = 0, problem_id: problemId } = parsedQuery.data as {
        limit?: number;
        offset?: number;
        problem_id?: string;
      };

      // Tenant isolation and the caller's problem filter are ANDed into one
      // WHERE, so narrowing by problem can never widen the tenant scope.
      const predicates = [];
      if (cols.hasTenantId && !req.tenant?.isAdmin) {
        predicates.push(eq(ANY(table).tenantId, req.tenant!.tenantId));
      }
      if (problemId !== undefined) predicates.push(eq(ANY(table).problemId, problemId));
      const query = ANY(currentDb().select().from(table));
      const rows = predicates.length
        ? await query.where(and(...predicates)).limit(limit).offset(offset)
        : await query.limit(limit).offset(offset);
      const items = (rows as Record<string, unknown>[]).map((row) =>
        decryptEntityPiiForResponse(entity.name, serializeRow(row)),
      );
      // ADR-0022: the list view must carry the same derived values as the item
      // view, or a caller sees two different truths for one agent.
      if (entity.name === "Agent") await withAgentCounters(items);
      reply.code(200);
      await recordApiCallUsage(req, entity, "List", 200);
      return { items, nextCursor: items.length === limit ? String(offset + limit) : null };
      });
    },

    async get(req, reply) {
      await requestPreamble(req, reply);
      return withRequestTenant(req, async () => {
      await readPreamble(req, reply, `Get${entity.name}`);
      const id = (req.params as { id: string }).id;
      const rows = await ANY(currentDb().select().from(table)).where(eq(idCol, id)).limit(1);
      if (!rows.length) throw Errors.notFound({ resource: entity.name, id });
      if (cols.hasTenantId) enforceRowTenant(rows[0] as Record<string, unknown>, req.tenant);
      // The ETag a conditional write will echo back in If-Match.
      if (cols.hasVersion) writeETag(reply, rowVersion(rows[0] as Record<string, unknown>));
      reply.code(200);
      await recordApiCallUsage(req, entity, "Get", 200);
      const payload = decryptEntityPiiForResponse(entity.name, serializeRow(rows[0]));
      if (entity.name === "Agent") await withAgentCounters([payload]);
      return payload;
      });
    },

    async update(req, reply) {
      await requestPreamble(req, reply);
      return withRequestTenant(req, async () => {
      const pre = await writePreamble(req, reply, `Update${entity.name}`);
      if (pre.replay !== undefined) {
        await recordApiCallUsage(req, entity, "Update", reply.statusCode, pre.idemScope);
        return pre.replay;
      }

      const id = (req.params as { id: string }).id;
      // Read the precondition AFTER the idempotency replay short-circuit above:
      // a replayed outcome is the earlier write's result, not a new one, so it
      // must not be re-gated on a version the caller has since moved past.
      const ifMatch = readPrecondition(req, cols.hasVersion);

      // Lifecycle-audit control fields (changedByAgentId, changeReason) are not
      // entity columns; peel them off before schema validation (the update
      // schema is .strict() and would otherwise reject them).
      const rawBody = (req.body ?? {}) as Record<string, unknown>;
      let control: { changedByAgentId?: unknown; changeReason?: unknown } = {};
      let bodyForParse: unknown = rawBody;
      if (entity.lifecycleAudit) {
        const { changedByAgentId, changeReason, ...rest } = rawBody;
        control = { changedByAgentId, changeReason };
        bodyForParse = rest;
      }

      const parsed = entity.update.safeParse(bodyForParse);
      if (!parsed.success) {
        throw validationErrorFromZod(parsed.error);
      }
      const patch: Record<string, unknown> = { ...(parsed.data as Record<string, unknown>) };
      delete patch.id; // identity is immutable (Rule 24)
      stampWritePath(entity, patch);
      if (entity.name === "Clause" && patch.type !== undefined && patch.verdictCritical === undefined) {
        patch.verdictCritical = defaultVerdictCritical(patch.type as ClauseType);
      }
      // FRAME Phase 0: keep the canonical form/hash consistent when the dedup
      // text field is edited. No collision check on update (the create gate owns
      // rejection); this only prevents a stale hash. Documented limitation: a
      // PATCH can move a row onto another's hash — the partial unique index is
      // the backstop in real Postgres.
      if (entity.dedup && typeof patch[entity.dedup.textField] === "string") {
        const { canonicalForm, canonicalHashValue } = computeDedupKey(patch[entity.dedup.textField] as string);
        patch.canonicalForm = canonicalForm;
        patch.canonicalHashValue = canonicalHashValue;
        patch.deduplicatedAt = new Date();
      }
      if (cols.hasUpdatedAt) patch.updatedAt = new Date();
      if (cols.hasVersion) patch.version = sql`${ANY(table).version} + 1`;

      const existingRows = await ANY(currentDb().select().from(table)).where(eq(idCol, id)).limit(1);
      if (!existingRows.length) throw Errors.notFound({ resource: entity.name, id });
      if (cols.hasTenantId) enforceRowTenant(existingRows[0] as Record<string, unknown>, req.tenant);
      // Adjudicate the precondition before any gate runs or any row is touched:
      // a stale writer must cost nothing and change nothing.
      if (cols.hasVersion) ensureMatch(ifMatch, rowVersion(existingRows[0] as Record<string, unknown>));
      // ADR-0021: same lock as the create path. The row itself is guarded by
      // OCC; this guards the problem-scoped GRAPH the gates are about to read.
      if (GATE_BEARING_ENTITIES.has(entity.name)) {
        (req as { __gatedEntity?: string }).__gatedEntity = entity.name;
        await lockProblemForGate((existingRows[0] as Record<string, unknown>).problemId);
      }
      const mergedForChecks = { ...(existingRows[0] as Record<string, unknown>), ...patch };
      if (entity.name === "Obstruction") await enforceObstructionTriage(mergedForChecks);
      if (
        entity.name === "Clause" &&
        (patch.status !== undefined || patch.claimId !== undefined || patch.verdictCritical !== undefined)
      ) {
        await enforceClauseSatisfaction(mergedForChecks);
      }
      if (entity.name === "JustificationSet") {
        await enforceUseGate(mergedForChecks);
        await enforceJustificationAcyclicity(mergedForChecks, String((existingRows[0] as Record<string, unknown>).id));
      }
      if (
        entity.name === "Claim" &&
        ["VRF", "DRV"].includes(String(mergedForChecks.qualityStatus)) &&
        mergedForChecks.minStrength != null &&
        patch.qualityStatus !== undefined
      ) {
        await enforceMinStrength(String((existingRows[0] as Record<string, unknown>).id), String(mergedForChecks.minStrength));
      }
      if (entity.name === "Claim" && patch.falsifier !== undefined) {
        const fErrors = falsifierErrors(String(mergedForChecks.statement ?? ""), patch.falsifier as string | undefined);
        if (fErrors.length) throw validationErrorFromRules(fErrors.join("; "), fErrors, {
          path: "/falsifier",
          rule: "falsifier-admission",
          law: "ADR-0011:falsifier-admission",
        });
      }
      if (entity.name === "Evidence") {
        enforceEvidenceDiscipline(mergedForChecks, existingRows[0] as Record<string, unknown>);
        if (mergedForChecks.voidedAt !== undefined && (existingRows[0] as Record<string, unknown>).voidedAt == null && mergedForChecks.lifecycle === "voided") {
          (patch as Record<string, unknown>).voidedAt = mergedForChecks.voidedAt;
        }
      }
      const advisoryReferences = await assertReferencesExist(entity, mergedForChecks, currentDb(), ENTITIES);

      let updatedRow: Record<string, unknown>;
      try {
        updatedRow = await applyUpdate(entity, id, encryptEntityPiiForStorage(entity.name, patch), control);
      } catch (error) {
        rethrowPersistenceError(error);
      }
      if (entity.name === "Clause") await recomputeProblemVerdict(updatedRow.problemId as string);
      // ADR-0035: a clause's satisfaction is read through its claim, so a claim
      // that moves can move a verdict. A no-op unless some clause names it.
      if (entity.name === "Claim") await recomputeVerdictsForClaims([String(updatedRow.id)]);
      if (entity.name === "Evidence" || entity.name === "JustificationSet") {
        await cascadeDirty(String(updatedRow.problemId), [String(updatedRow.claimId)]);
      } else if (entity.name === "Claim") {
        await cascadeDirty(String(updatedRow.problemId), [String(updatedRow.id)]);
      }
      const payload = decryptEntityPiiForResponse(entity.name, serializeRow(updatedRow));
      await emitDanglingAdvisoryReferences(entity, advisoryReferences, req.tenant?.tenantId);
      await enqueueEvent(`${entity.name}Updated`, payload, req.tenant?.tenantId ?? null);
      // The NEW version — the ETag the caller must hold for its next write.
      if (cols.hasVersion) writeETag(reply, rowVersion(updatedRow));
      if (GATE_BEARING_ENTITIES.has(entity.name)) countGatedWrite(entity.name, "allowed");
      reply.code(200);
      await recordApiCallUsage(req, entity, "Update", 200, pre.idemScope);
      if (pre.idem) {
        await rememberOutcome(
          req.tenant!.tenantId,
          pre.idemScope,
          pre.idem,
          RUNTIME_CONFIG.idempotencyTtlS,
          payload,
          200,
          pre.bodyHash,
        );
      }
      return payload;
      });
    },

    async remove(req, reply) {
      await requestPreamble(req, reply);
      return withRequestTenant(req, async () => {
      const pre = await writePreamble(req, reply, `Delete${entity.name}`);
      if (pre.replay !== undefined) {
        await recordApiCallUsage(req, entity, "Delete", reply.statusCode, pre.idemScope);
        return pre.replay;
      }

      const id = (req.params as { id: string }).id;
      const ifMatch = readPrecondition(req, cols.hasVersion);
      // A lost DELETE is as destructive as a lost UPDATE, so the same
      // precondition guards it. The row is now read whenever tenancy OR a
      // supplied If-Match needs it — not for tenancy alone.
      if (cols.hasTenantId || ifMatch !== undefined) {
        const rows = await ANY(currentDb().select().from(table)).where(eq(idCol, id)).limit(1);
        if (!rows.length) throw Errors.notFound({ resource: entity.name, id });
        if (cols.hasTenantId) enforceRowTenant(rows[0] as Record<string, unknown>, req.tenant);
        if (cols.hasVersion) ensureMatch(ifMatch, rowVersion(rows[0] as Record<string, unknown>));
      }
      const deleted = await ANY(currentDb().delete(table)).where(eq(idCol, id)).returning();
      if (!deleted.length) throw Errors.notFound({ resource: entity.name, id });
      if (entity.name === "Clause") await recomputeProblemVerdict(deleted[0].problemId as string);
      if (entity.name === "Claim") await recomputeVerdictsForClaims([String(deleted[0].id)]);
      await enqueueEvent(`${entity.name}Deleted`, { id }, req.tenant?.tenantId ?? null);
      await recordApiCallUsage(req, entity, "Delete", 204, pre.idemScope);
      if (pre.idem) {
        await rememberOutcome(
          req.tenant!.tenantId,
          pre.idemScope,
          pre.idem,
          RUNTIME_CONFIG.idempotencyTtlS,
          null,
          204,
          pre.bodyHash,
        );
      }
      reply.code(204).send();
      return reply;
      });
    },
  };
}
