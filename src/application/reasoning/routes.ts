// FRAME Phase 2 reasoning routes.
//
// Automated extraction and OWL-style inference are advisory. These routes write
// candidates/inferences first; separate resolve endpoints materialize accepted
// outputs into claims/facts, ontology axioms, or curated equivalence tables.

import { randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import {
  ExternalReasoningServiceError as CanonicalExtractorFailure,
  canonicalExtractorConfig,
  extractCanonicalTriples,
  isCanonicalExtractorEnabled,
  type ExternalReasoningFailure as CanonicalExtractorFailureRecord,
} from "../../infrastructure/canonical-extractor.js";
import {
  ExternalReasoningServiceError as OwlReasonerFailure,
  isOwlReasonerEnabled,
  owlReasonerConfig,
  runOwlReasoner,
  type ExternalReasoningFailure as OwlReasonerFailureRecord,
  type OntologyAxiomInput,
} from "../../infrastructure/owl-reasoner.js";
import { tenantExternalReasoningMonthlySpendLimitCents } from "../../generated/config.js";
import { currentDb, withCurrentTransaction } from "../../generated/db.js";
import {
  canonicalTripleCandidates,
  claimAuditLog,
  claims,
  entityEquivalences,
  eventsOutbox,
  ontologyAxioms,
  propertyEquivalences,
  reasoningInferences,
  facts,
  tenantModelConfigs,
} from "../../generated/db/schema.js";
import { Errors } from "../errors/factories.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize } from "../../generated/middleware/rbac.js";
import { numericKeysOf, registerPolicies, serializeRow as serializeRowShared } from "../route-helpers.js";
import { openapi } from "../../generated/openapi.js";
import {
  recordDuplicateInferenceSuppression,
  recordReasoningExtractRequest,
  recordReasoningInferenceRequest,
  recordReasoningMaterialization,
  recordReasoningReviewDecision,
} from "../../infrastructure/reasoning-observability.js";

const ANY = (x: unknown) => x as any;
const WRITE_ROLES = ["researcher", "admin"];
const READ_ROLES = ["viewer", "researcher", "admin"];

const registerPolicy = registerPolicies;

async function writePreamble(req: FastifyRequest, reply: FastifyReply, op: string): Promise<void> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, op);
}

// One shared mapper (route-helpers): NULL omitted, dates ISO, and pg numeric
// strings coerced to JSON numbers (CONTENT-03). Both review tables funnel
// through here; their numeric columns are unioned.
const REVIEW_NUMERIC_KEYS: ReadonlySet<string> = new Set([
  ...numericKeysOf(canonicalTripleCandidates),
  ...numericKeysOf(reasoningInferences),
]);
const serializeRow = (row: Record<string, unknown>) => serializeRowShared(row, REVIEW_NUMERIC_KEYS);

function nullableEq(column: any, value: unknown) {
  return value == null ? isNull(column) : eq(column, value as any);
}

const ExtractBody = z
  .object({
    sourceTable: z.string().min(1).default("raw_text"),
    sourceId: z.string().min(1).optional(),
    statement: z.string().min(1),
    extractionMethod: z.string().min(1).optional(),
    allowDeterministicFallback: z.boolean().optional(),
  })
  .strict();

const InferBody = z
  .object({
    allowLocalFallback: z.boolean().optional(),
  })
  .strict();

const ResolveBody = z
  .object({
    outcome: z.enum(["accepted", "rejected"]),
    reviewedByAgentId: z.string().min(1),
    note: z.string().min(1).optional(),
  })
  .strict();

async function sourceVersionForCandidate(sourceTable: string, sourceId: string | null | undefined): Promise<number> {
  if (!sourceId) return 1;
  if (sourceTable === "claims") {
    const rows = await ANY(currentDb().select({ version: claims.version }).from(claims)).where(eq(claims.id, sourceId)).limit(1);
    return Number(rows[0]?.version ?? 1);
  }
  if (sourceTable === "facts") {
    const rows = await ANY(currentDb().select({ version: facts.version }).from(facts)).where(eq(facts.id, sourceId)).limit(1);
    return Number(rows[0]?.version ?? 1);
  }
  return 1;
}

async function findPendingCanonicalTripleCandidate(
  conn: ReturnType<typeof currentDb>,
  candidate: {
    problemId: string;
    sourceTable: string;
    sourceId: string | null;
    subject: string;
    predicate: string;
    object: string | null;
  },
): Promise<Record<string, unknown> | null> {
  const rows = await ANY(conn.select().from(canonicalTripleCandidates))
    .where(
      and(
        eq(canonicalTripleCandidates.problemId, candidate.problemId),
        eq(canonicalTripleCandidates.sourceTable, candidate.sourceTable),
        nullableEq(canonicalTripleCandidates.sourceId, candidate.sourceId),
        eq(canonicalTripleCandidates.subject, candidate.subject),
        eq(canonicalTripleCandidates.predicate, candidate.predicate),
        nullableEq(canonicalTripleCandidates.object, candidate.object),
        eq(canonicalTripleCandidates.status, "pending"),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

type ExternalReasoningService = "canonical_extractor" | "owl_reasoner";
type ExternalReasoningStatus = "success" | "failure" | "fallback";

interface ExternalReasoningUsage {
  service: ExternalReasoningService;
  operation: "ExtractCanonicalTriples" | "RunReasoningInference";
  inputUnits: number;
  estimatedTokens: number;
  estimatedCostCents: number;
}

type ExternalReasoningConfig = {
  url?: string;
  headers?: Record<string, string>;
};

function spendPeriod(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

function estimateCanonicalExtractorUsage(statement: string): ExternalReasoningUsage {
  const estimatedTokens = Math.max(1, Math.ceil(statement.length / 4));
  return {
    service: "canonical_extractor",
    operation: "ExtractCanonicalTriples",
    inputUnits: statement.length,
    estimatedTokens,
    estimatedCostCents: Math.max(1, Math.ceil(estimatedTokens / 1_000)),
  };
}

function estimateOwlReasonerUsage(axiomCount: number): ExternalReasoningUsage {
  return {
    service: "owl_reasoner",
    operation: "RunReasoningInference",
    inputUnits: axiomCount,
    estimatedTokens: 0,
    estimatedCostCents: Math.max(1, Math.ceil(Math.max(1, axiomCount) / 100)),
  };
}

function usagePayload(row: { payload: unknown }): Record<string, unknown> {
  return row.payload && typeof row.payload === "object" ? row.payload as Record<string, unknown> : {};
}

function secretHeadersForTenantModelConfig(config: { apiKeyEnvVar?: string | null; authHeaderName?: string | null }): Record<string, string> {
  if (!config.apiKeyEnvVar) return {};
  const secret = process.env[config.apiKeyEnvVar];
  if (!secret) return {};
  const headerName = config.authHeaderName?.trim() || "authorization";
  return headerName.toLowerCase() === "authorization" ? { [headerName]: `Bearer ${secret}` } : { [headerName]: secret };
}

async function resolveExternalReasoningConfig(req: FastifyRequest, service: ExternalReasoningService): Promise<ExternalReasoningConfig> {
  const fallback = service === "canonical_extractor" ? canonicalExtractorConfig() : owlReasonerConfig();
  const tenantId = req.tenant?.tenantId ?? req.auth?.tenantId;
  if (!tenantId) return fallback;

  const rows = await currentDb()
    .select()
    .from(tenantModelConfigs)
    .where(and(eq(tenantModelConfigs.tenantId, tenantId), eq(tenantModelConfigs.service, service), eq(tenantModelConfigs.enabled, true)))
    .limit(1);
  const config = rows[0];
  if (!config) return fallback;
  return {
    url: config.endpointUrl,
    headers: secretHeadersForTenantModelConfig(config),
  };
}

async function currentExternalReasoningSpendCents(tenantId: string, period = spendPeriod()): Promise<number> {
  const rows = await currentDb()
    .select({ payload: eventsOutbox.payload })
    .from(eventsOutbox)
    .where(and(eq(eventsOutbox.tenantId, tenantId), eq(eventsOutbox.eventName, "ReasoningExternalUsageRecorded")));
  return rows.reduce((sum, row) => {
    const payload = usagePayload(row);
    if (payload.spendPeriod !== period) return sum;
    const cents = typeof payload.estimatedCostCents === "number" && Number.isFinite(payload.estimatedCostCents)
      ? payload.estimatedCostCents
      : 0;
    return sum + cents;
  }, 0);
}

async function enforceExternalReasoningSpendLimit(req: FastifyRequest, usage: ExternalReasoningUsage): Promise<void> {
  const limitCents = tenantExternalReasoningMonthlySpendLimitCents();
  await withRequestTenant(req, async () => {
    if (limitCents <= 0) return;
    const tenantId = req.tenant!.tenantId;
    const currentSpendCents = await currentExternalReasoningSpendCents(tenantId);
    if (currentSpendCents + usage.estimatedCostCents > limitCents) {
      throw Errors.rateLimited("tenant external reasoning spend limit exceeded", 60);
    }
  });
}

async function recordExternalReasoningUsage(
  req: FastifyRequest,
  problemId: string,
  usage: ExternalReasoningUsage,
  status: ExternalReasoningStatus,
  fallbackUsed: boolean,
): Promise<void> {
  await enqueueEvent(
    "ReasoningExternalUsageRecorded",
    {
      problemId,
      service: usage.service,
      operation: usage.operation,
      status,
      fallbackUsed,
      inputUnits: usage.inputUnits,
      estimatedTokens: usage.estimatedTokens,
      estimatedCostCents: usage.estimatedCostCents,
      spendPeriod: spendPeriod(),
      at: new Date().toISOString(),
    },
    req.tenant?.tenantId ?? req.auth?.tenantId ?? null,
  );
}

async function recordExternalAttemptFailure(
  req: FastifyRequest,
  problemId: string,
  failure: CanonicalExtractorFailureRecord | OwlReasonerFailureRecord,
): Promise<void> {
  await enqueueEvent(
    "ReasoningExternalAttemptFailed",
    {
      problemId,
      service: failure.service,
      fallbackUsed: failure.fallbackUsed,
      message: failure.message.slice(0, 500),
      at: new Date().toISOString(),
    },
    ((req as any).tenant?.tenantId as string | undefined) ?? null,
  );
}

async function extractTriples(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await writePreamble(req, reply, "ExtractCanonicalTriples");
  const problemId = (req.params as { problemId: string }).problemId;
  const parsed = ExtractBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);

  const extractorConfig = await resolveExternalReasoningConfig(req, "canonical_extractor");
  const externalUsage = isCanonicalExtractorEnabled(extractorConfig)
    ? estimateCanonicalExtractorUsage(parsed.data.statement)
    : null;
  if (externalUsage) {
    await enforceExternalReasoningSpendLimit(req, externalUsage);
  }
  const now = new Date();
  let extraction: Awaited<ReturnType<typeof extractCanonicalTriples>>;
  try {
    extraction = await extractCanonicalTriples(parsed.data.statement, extractorConfig, fetch, {
      allowDeterministicFallback: parsed.data.allowDeterministicFallback ?? false,
    });
  } catch (e) {
    if (e instanceof CanonicalExtractorFailure) {
      await recordExternalAttemptFailure(req, problemId, {
        service: e.service,
        message: e.message,
        fallbackUsed: e.fallbackUsed,
      });
      if (externalUsage) {
        await recordExternalReasoningUsage(req, problemId, externalUsage, "failure", e.fallbackUsed);
      }
      throw Errors.externalServiceFailed(e.message);
    }
    throw e;
  }
  if (extraction.externalFailure) {
    await recordExternalAttemptFailure(req, problemId, extraction.externalFailure);
    if (externalUsage) {
      await recordExternalReasoningUsage(req, problemId, externalUsage, "fallback", extraction.externalFailure.fallbackUsed);
    }
  } else if (externalUsage) {
    await recordExternalReasoningUsage(req, problemId, externalUsage, "success", false);
  }
  return withRequestTenant(req, async () => {
    const method = parsed.data.extractionMethod ?? extraction.extractionMethod;
    const candidates = extraction.candidates;
    const inserted: Record<string, unknown>[] = [];
    for (const c of candidates) {
      const row = {
        id: randomUUID(),
        tenantId: req.tenant!.tenantId,
        problemId,
        sourceTable: parsed.data.sourceTable,
        sourceId: parsed.data.sourceId ?? null,
        statement: parsed.data.statement,
        subject: c.subject,
        predicate: c.predicate,
        object: c.object ?? null,
        confidence: c.confidence.toFixed(2),
        extractionMethod: method,
        rationale: c.rationale,
        sourceSpan: c.sourceSpan,
        status: "pending",
        createdAt: now,
        version: await sourceVersionForCandidate(parsed.data.sourceTable, parsed.data.sourceId),
      };
      const existing = await findPendingCanonicalTripleCandidate(currentDb(), row);
      if (existing) {
        inserted.push(existing);
        continue;
      }
      const rows = await ANY(currentDb().insert(canonicalTripleCandidates)).values(row).returning();
      inserted.push(rows[0] as Record<string, unknown>);
    }
    recordReasoningExtractRequest(problemId, parsed.data.sourceTable, method, inserted.length);
    reply.code(201);
    return { items: (inserted as Record<string, unknown>[]).map(serializeRow), count: inserted.length };
  });
}

async function resolveTripleCandidate(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await writePreamble(req, reply, "ResolveCanonicalTripleCandidate");
  const id = (req.params as { id: string }).id;
  const parsed = ResolveBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);

  return withRequestTenant(req, async () => {
    const updated = await withCurrentTransaction(async (tx) => {
      const found = await ANY(tx.select().from(canonicalTripleCandidates))
        .where(eq(canonicalTripleCandidates.id, id))
        .limit(1);
      if (!found.length) throw Errors.notFound({ resource: "CanonicalTripleCandidate", id });
      const row = found[0] as Record<string, unknown>;
      if (row.status !== "pending") {
        throw Errors.invalidStateTransition(`canonical triple candidate ${id} is already ${String(row.status)}`, ["accepted", "rejected"]);
      }

      let appliedAt: Date | null = null;
      if (parsed.data.outcome === "accepted") {
        if (row.sourceTable === "claims" && row.sourceId) {
          const sourceRows = await ANY(tx.select().from(claims))
            .where(eq(claims.id, row.sourceId as string))
            .limit(1);
          if (!sourceRows.length) {
            recordReasoningMaterialization("canonical_triple_candidate", "claims", "failure");
            throw Errors.notFound({ resource: "Claim", id: String(row.sourceId), path: "/sourceId" });
          }
          const source = sourceRows[0] as Record<string, unknown>;
          const expectedVersion = Number(row.version);
          if (Number(source.version) !== expectedVersion) {
            recordReasoningMaterialization("canonical_triple_candidate", "claims", "failure");
            throw Errors.versionConflict("source claim changed since candidate extraction");
          }
          const r = await ANY(tx.update(claims))
            .set({
              subject: row.subject,
              predicate: row.predicate,
              object: row.object ?? null,
              updatedAt: new Date(),
              version: sql`${claims.version} + 1`,
            })
            .where(and(eq(claims.id, row.sourceId as string), eq(claims.version, expectedVersion)))
            .returning();
          if (!r.length) {
            recordReasoningMaterialization("canonical_triple_candidate", "claims", "failure");
            throw Errors.versionConflict("source claim changed during candidate materialization");
          }
          await ANY(tx.insert(claimAuditLog)).values({
            id: randomUUID(),
            tenantId: source.tenantId ?? row.tenantId ?? null,
            claimId: row.sourceId,
            previousState: source.lifecycleStatus ?? null,
            newState: source.lifecycleStatus ?? "asserted",
            changedByAgentId: parsed.data.reviewedByAgentId,
            changedAt: new Date(),
            reason: "phase2 canonical triple materialization",
            metadata: {
              canonicalTripleCandidateId: id,
              previousTriple: {
                subject: source.subject ?? null,
                predicate: source.predicate ?? null,
                object: source.object ?? null,
              },
              newTriple: {
                subject: row.subject,
                predicate: row.predicate,
                object: row.object ?? null,
              },
            },
          });
          appliedAt = new Date();
        } else if (row.sourceTable === "facts" && row.sourceId) {
          const sourceRows = await ANY(tx.select().from(facts))
            .where(eq(facts.id, row.sourceId as string))
            .limit(1);
          if (!sourceRows.length) {
            recordReasoningMaterialization("canonical_triple_candidate", "facts", "failure");
            throw Errors.notFound({ resource: "Fact", id: String(row.sourceId), path: "/sourceId" });
          }
          const expectedVersion = Number(row.version);
          if (Number((sourceRows[0] as Record<string, unknown>).version) !== expectedVersion) {
            recordReasoningMaterialization("canonical_triple_candidate", "facts", "failure");
            throw Errors.versionConflict("source fact changed since candidate extraction");
          }
          const r = await ANY(tx.update(facts))
            .set({
              subject: row.subject,
              predicate: row.predicate,
              object: row.object ?? null,
              updatedAt: new Date(),
              version: sql`${facts.version} + 1`,
            })
            .where(and(eq(facts.id, row.sourceId as string), eq(facts.version, expectedVersion)))
            .returning();
          if (!r.length) {
            recordReasoningMaterialization("canonical_triple_candidate", "facts", "failure");
            throw Errors.versionConflict("source fact changed during candidate materialization");
          }
          appliedAt = new Date();
        }
      }

      const rows = await ANY(tx.update(canonicalTripleCandidates))
        .set({
          status: parsed.data.outcome,
          reviewedByAgentId: parsed.data.reviewedByAgentId,
          reviewedAt: new Date(),
          reviewNote: parsed.data.note ?? null,
          appliedAt,
          version: sql`${canonicalTripleCandidates.version} + 1`,
        })
        .where(eq(canonicalTripleCandidates.id, id))
        .returning();
      return rows[0] as Record<string, unknown>;
    });

    reply.code(200);
    recordReasoningReviewDecision(
      "canonical_triple_candidate",
      parsed.data.reviewedByAgentId,
      parsed.data.outcome,
      (updated as Record<string, unknown>).confidence,
    );
    if (parsed.data.outcome === "accepted" && (updated as Record<string, unknown>).appliedAt) {
      recordReasoningMaterialization("canonical_triple_candidate", String((updated as Record<string, unknown>).sourceTable), "success");
    }
    return serializeRow(updated);
  });
}

async function loadAxioms(problemId: string): Promise<OntologyAxiomInput[]> {
  const [axioms, entEq, propEq] = await Promise.all([
    ANY(currentDb().select().from(ontologyAxioms)).where(eq(ontologyAxioms.problemId, problemId)),
    ANY(currentDb().select().from(entityEquivalences)).where(eq(entityEquivalences.problemId, problemId)),
    ANY(currentDb().select().from(propertyEquivalences)).where(eq(propertyEquivalences.problemId, problemId)),
  ]);
  return [
    ...(axioms as Array<Record<string, unknown>>).map((a) => ({
      id: String(a.id),
      axiomType: a.axiomType as OntologyAxiomInput["axiomType"],
      subject: String(a.subject),
      predicate: String(a.predicate),
      object: String(a.object),
      confidence: a.confidence == null ? null : Number(a.confidence),
    })),
    ...(entEq as Array<Record<string, unknown>>).map((a) => ({
      id: String(a.id),
      axiomType: "entity_equivalence" as const,
      subject: String(a.entityA),
      predicate: "same_as",
      object: String(a.entityB),
      confidence: a.confidence == null ? null : Number(a.confidence),
    })),
    ...(propEq as Array<Record<string, unknown>>).map((a) => ({
      id: String(a.id),
      axiomType: "property_equivalence" as const,
      subject: String(a.propertyA),
      predicate: "equivalent_property",
      object: String(a.propertyB),
      confidence: a.confidence == null ? null : Number(a.confidence),
    })),
  ];
}

async function runInference(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await writePreamble(req, reply, "RunReasoningInference");
  const problemId = (req.params as { problemId: string }).problemId;
  const parsed = InferBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);
  const axioms = await withRequestTenant(req, async () => loadAxioms(problemId));
  const reasonerConfig = await resolveExternalReasoningConfig(req, "owl_reasoner");
  const externalUsage = isOwlReasonerEnabled(reasonerConfig) ? estimateOwlReasonerUsage(axioms.length) : null;
  if (externalUsage) {
    await enforceExternalReasoningSpendLimit(req, externalUsage);
  }
  let reasoned: Awaited<ReturnType<typeof runOwlReasoner>>;
  try {
    reasoned = await runOwlReasoner(axioms, reasonerConfig, fetch, {
      allowLocalFallback: parsed.data.allowLocalFallback ?? false,
    });
  } catch (e) {
    if (e instanceof OwlReasonerFailure) {
      await recordExternalAttemptFailure(req, problemId, {
        service: e.service,
        message: e.message,
        fallbackUsed: e.fallbackUsed,
      });
      if (externalUsage) {
        await recordExternalReasoningUsage(req, problemId, externalUsage, "failure", e.fallbackUsed);
      }
      throw Errors.externalServiceFailed(e.message);
    }
    throw e;
  }
  if (reasoned.externalFailure) {
    await recordExternalAttemptFailure(req, problemId, reasoned.externalFailure);
    if (externalUsage) {
      await recordExternalReasoningUsage(req, problemId, externalUsage, "fallback", reasoned.externalFailure.fallbackUsed);
    }
  } else if (externalUsage) {
    await recordExternalReasoningUsage(req, problemId, externalUsage, "success", false);
  }
  return withRequestTenant(req, async () => {
    const { reasoner, inferences } = reasoned;
    const inserted: Record<string, unknown>[] = [];
    for (const i of inferences) {
      const existing = await ANY(currentDb().select().from(reasoningInferences))
        .where(
          and(
            eq(reasoningInferences.problemId, problemId),
            eq(reasoningInferences.inferenceType, i.inferenceType),
            eq(reasoningInferences.subject, i.subject),
            eq(reasoningInferences.predicate, i.predicate),
            eq(reasoningInferences.object, i.object),
          ),
        )
        .limit(1);
      if (existing.length) continue;
      const rows = await ANY(currentDb().insert(reasoningInferences))
        .values({
          id: randomUUID(),
          tenantId: req.tenant!.tenantId,
          problemId,
          inferenceType: i.inferenceType,
          subject: i.subject,
          predicate: i.predicate,
          object: i.object,
          confidence: i.confidence.toFixed(2),
          reasoner,
          explanation: i.explanation,
          supportingAxiomIds: i.supportingAxiomIds,
          status: "pending",
          createdAt: new Date(),
          version: 1,
        })
        .returning();
      inserted.push(rows[0] as Record<string, unknown>);
    }
    recordReasoningInferenceRequest(problemId, reasoner, axioms.length, inserted.length);
    recordDuplicateInferenceSuppression(problemId, reasoner, inferences.length - inserted.length);
    reply.code(201);
    return { reasoner, items: inserted.map(serializeRow), count: inserted.length };
  });
}

async function resolveInference(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await writePreamble(req, reply, "ResolveReasoningInference");
  const id = (req.params as { id: string }).id;
  const parsed = ResolveBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);

  return withRequestTenant(req, async () => {
    const updated = await withCurrentTransaction(async (tx) => {
      const found = await ANY(tx.select().from(reasoningInferences))
        .where(eq(reasoningInferences.id, id))
        .limit(1);
      if (!found.length) throw Errors.notFound({ resource: "ReasoningInference", id });
      const row = found[0] as Record<string, unknown>;
      if (row.status !== "pending") {
        throw Errors.invalidStateTransition(`reasoning inference ${id} is already ${String(row.status)}`, ["accepted", "rejected"]);
      }

      let propagatedToTable: string | null = null;
      let propagatedToId: string | null = null;
      if (parsed.data.outcome === "accepted") {
        if (row.inferenceType === "entity_equivalence") {
          const created = await ANY(tx.insert(entityEquivalences))
            .values({
              id: randomUUID(),
              tenantId: row.tenantId ?? null,
              problemId: row.problemId,
              entityA: row.subject,
              entityB: row.object,
              confidence: row.confidence,
              rationale: row.explanation,
              assertedByAgentId: parsed.data.reviewedByAgentId,
              createdAt: new Date(),
              version: 1,
            })
            .returning();
          propagatedToTable = "entity_equivalences";
          propagatedToId = String(created[0].id);
        } else if (row.inferenceType === "property_equivalence") {
          const created = await ANY(tx.insert(propertyEquivalences))
            .values({
              id: randomUUID(),
              tenantId: row.tenantId ?? null,
              problemId: row.problemId,
              propertyA: row.subject,
              propertyB: row.object,
              confidence: row.confidence,
              rationale: row.explanation,
              assertedByAgentId: parsed.data.reviewedByAgentId,
              createdAt: new Date(),
              version: 1,
            })
            .returning();
          propagatedToTable = "property_equivalences";
          propagatedToId = String(created[0].id);
        } else if (row.inferenceType !== "shacl_violation") {
          const created = await ANY(tx.insert(ontologyAxioms))
            .values({
              id: randomUUID(),
              tenantId: row.tenantId ?? null,
              problemId: row.problemId,
              axiomType: row.inferenceType,
              subject: row.subject,
              predicate: row.predicate,
              object: row.object,
              confidence: row.confidence,
              rationale: row.explanation,
              assertedByAgentId: parsed.data.reviewedByAgentId,
              createdAt: new Date(),
              version: 1,
            })
            .returning();
          propagatedToTable = "ontology_axioms";
          propagatedToId = String(created[0].id);
        }
      }

      const rows = await ANY(tx.update(reasoningInferences))
        .set({
          status: parsed.data.outcome,
          propagatedToTable,
          propagatedToId,
          reviewedByAgentId: parsed.data.reviewedByAgentId,
          reviewedAt: new Date(),
          reviewNote: parsed.data.note ?? null,
          version: sql`${reasoningInferences.version} + 1`,
        })
        .where(eq(reasoningInferences.id, id))
        .returning();
      return rows[0] as Record<string, unknown>;
    });

    reply.code(200);
    recordReasoningReviewDecision(
      "reasoning_inference",
      parsed.data.reviewedByAgentId,
      parsed.data.outcome,
      (updated as Record<string, unknown>).confidence,
    );
    if (parsed.data.outcome === "accepted" && (updated as Record<string, unknown>).propagatedToTable) {
      recordReasoningMaterialization("reasoning_inference", String((updated as Record<string, unknown>).propagatedToTable), "success");
    }
    return serializeRow(updated);
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  const tripleCandidate = {
    type: "object",
    additionalProperties: false,
    required: [
      "id",
      "problemId",
      "sourceTable",
      "statement",
      "subject",
      "predicate",
      "confidence",
      "extractionMethod",
      "status",
      "createdAt",
      "version",
    ],
    properties: {
      id: { type: "string" },
      problemId: { type: "string" },
      sourceTable: { type: "string" },
      sourceId: { type: ["string", "null"] },
      statement: { type: "string" },
      subject: { type: "string" },
      predicate: { type: "string" },
      object: { type: ["string", "null"] },
      confidence: { type: "string" },
      extractionMethod: { type: "string" },
      rationale: { type: ["string", "null"] },
      sourceSpan: { type: ["string", "null"] },
      status: { type: "string", enum: ["pending", "accepted", "rejected"] },
      reviewedByAgentId: { type: ["string", "null"] },
      reviewedAt: { type: ["string", "null"], format: "date-time" },
      reviewNote: { type: ["string", "null"] },
      appliedAt: { type: ["string", "null"], format: "date-time" },
      createdAt: { type: "string", format: "date-time" },
      version: { type: "integer" },
    },
  };
  const reasoningInference = {
    type: "object",
    additionalProperties: false,
    required: [
      "id",
      "problemId",
      "inferenceType",
      "subject",
      "predicate",
      "object",
      "confidence",
      "reasoner",
      "explanation",
      "supportingAxiomIds",
      "status",
      "createdAt",
      "version",
    ],
    properties: {
      id: { type: "string" },
      problemId: { type: "string" },
      inferenceType: {
        type: "string",
        enum: [
          "entity_equivalence",
          "property_equivalence",
          "entity_subsumption",
          "property_subsumption",
          "domain",
          "range",
          "shacl_violation",
        ],
      },
      subject: { type: "string" },
      predicate: { type: "string" },
      object: { type: "string" },
      confidence: { type: "string" },
      reasoner: { type: "string" },
      explanation: { type: "string" },
      supportingAxiomIds: { type: ["array", "null"], items: { type: "string" } },
      status: { type: "string", enum: ["pending", "accepted", "rejected"] },
      propagatedToTable: { type: ["string", "null"] },
      propagatedToId: { type: ["string", "null"] },
      reviewedByAgentId: { type: ["string", "null"] },
      reviewedAt: { type: ["string", "null"], format: "date-time" },
      reviewNote: { type: ["string", "null"] },
      createdAt: { type: "string", format: "date-time" },
      version: { type: "integer" },
    },
  };
  const extractRequest = {
    type: "object",
    additionalProperties: false,
    required: ["statement"],
    properties: {
      sourceTable: { type: "string", minLength: 1, default: "raw_text" },
      sourceId: { type: "string", minLength: 1 },
      statement: { type: "string", minLength: 1 },
      extractionMethod: { type: "string", minLength: 1 },
      allowDeterministicFallback: { type: "boolean" },
    },
  };
  const resolveRequest = {
    type: "object",
    additionalProperties: false,
    required: ["outcome", "reviewedByAgentId"],
    properties: {
      outcome: { type: "string", enum: ["accepted", "rejected"] },
      reviewedByAgentId: { type: "string", minLength: 1 },
      note: { type: "string", minLength: 1 },
    },
  };
  const inferRequest = {
    type: "object",
    additionalProperties: false,
    properties: {
      allowLocalFallback: { type: "boolean" },
    },
  };
  const extractResponse = {
    type: "object",
    additionalProperties: false,
    required: ["items", "count"],
    properties: {
      items: { type: "array", items: tripleCandidate },
      count: { type: "integer", minimum: 0 },
    },
  };
  const inferenceResponse = {
    type: "object",
    additionalProperties: false,
    required: ["reasoner", "items", "count"],
    properties: {
      reasoner: { type: "string" },
      items: { type: "array", items: reasoningInference },
      count: { type: "integer", minimum: 0 },
    },
  };
  paths["/problems/{problemId}/reasoning/extract"] = {
    post: {
      operationId: "ExtractCanonicalTriples",
      summary: "Extract advisory canonical-triple candidates from text (FRAME Phase 2)",
      tags: ["reasoning"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      requestBody: { required: true, content: { "application/json": { schema: extractRequest } } },
      responses: {
        "201": { description: "Candidates created", content: { "application/json": { schema: extractResponse } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "502": { description: "external_service_failed", content: problem },
        "422": { description: "validation_failed", content: problem },
      },
    },
  };
  paths["/canonical-triple-candidates/{id}/resolve"] = {
    post: {
      operationId: "ResolveCanonicalTripleCandidate",
      summary: "Accept or reject a canonical-triple candidate; accepted claim/fact candidates materialize to SQL",
      tags: ["reasoning"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: { required: true, content: { "application/json": { schema: resolveRequest } } },
      responses: {
        "200": { description: "Resolved", content: { "application/json": { schema: tripleCandidate } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
        "409": { description: "invalid_state_transition", content: problem },
        "422": { description: "validation_failed", content: problem },
      },
    },
  };
  paths["/problems/{problemId}/reasoning/infer"] = {
    post: {
      operationId: "RunReasoningInference",
      summary: "Run OWL-style inference and store advisory reasoning inferences (FRAME Phase 2)",
      tags: ["reasoning"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      requestBody: { required: false, content: { "application/json": { schema: inferRequest } } },
      responses: {
        "201": { description: "Inferences created", content: { "application/json": { schema: inferenceResponse } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "502": { description: "external_service_failed", content: problem },
        "422": { description: "validation_failed", content: problem },
      },
    },
  };
  paths["/reasoning-inferences/{id}/resolve"] = {
    post: {
      operationId: "ResolveReasoningInference",
      summary: "Accept or reject an inference; accepted outputs are propagated to SQL",
      tags: ["reasoning"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: { required: true, content: { "application/json": { schema: resolveRequest } } },
      responses: {
        "200": { description: "Resolved", content: { "application/json": { schema: reasoningInference } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
        "409": { description: "invalid_state_transition", content: problem },
        "422": { description: "validation_failed", content: problem },
      },
    },
  };
}

export function registerReasoningRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicy("ExtractCanonicalTriples", WRITE_ROLES);
  registerPolicy("ResolveCanonicalTripleCandidate", WRITE_ROLES);
  registerPolicy("RunReasoningInference", WRITE_ROLES);
  registerPolicy("ResolveReasoningInference", WRITE_ROLES);
  app.post("/problems/:problemId/reasoning/extract", extractTriples);
  app.post("/canonical-triple-candidates/:id/resolve", resolveTripleCandidate);
  app.post("/problems/:problemId/reasoning/infer", runInference);
  app.post("/reasoning-inferences/:id/resolve", resolveInference);
  injectOpenApi();
}
