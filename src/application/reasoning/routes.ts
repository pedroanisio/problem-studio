// FRAME Phase 2 reasoning routes.
//
// Automated extraction and OWL-style inference are advisory. These routes write
// candidates/inferences first; separate resolve endpoints materialize accepted
// outputs into claims/facts, ontology axioms, or curated equivalence tables.

import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { extractCanonicalTriples } from "../../infrastructure/canonical-extractor.js";
import { runOwlReasoner, type OntologyAxiomInput } from "../../infrastructure/owl-reasoner.js";
import { db } from "../../generated/db.js";
import {
  canonicalTripleCandidates,
  claims,
  entityEquivalences,
  ontologyAxioms,
  propertyEquivalences,
  reasoningInferences,
  facts,
} from "../../generated/db/schema.js";
import { DomainError } from "../../generated/errors.js";
import { authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";

const ANY = (x: unknown) => x as any;
const WRITE_ROLES = ["researcher", "admin"];
const READ_ROLES = ["viewer", "researcher", "admin"];

function rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

function registerPolicy(op: string, roles: string[]): void {
  POLICIES[op] = { schemes: ["bearerAuth"], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => rolesInclude(ctx, roles);
}

async function writePreamble(req: FastifyRequest, reply: FastifyReply, op: string): Promise<void> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, op);
}

function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Date ? v.toISOString() : v;
  return out;
}

const ExtractBody = z
  .object({
    sourceTable: z.string().min(1).default("raw_text"),
    sourceId: z.string().min(1).optional(),
    statement: z.string().min(1),
    extractionMethod: z.string().min(1).optional(),
  })
  .strict();

const ResolveBody = z
  .object({
    outcome: z.enum(["accepted", "rejected"]),
    reviewedByAgentId: z.string().min(1),
    note: z.string().min(1).optional(),
  })
  .strict();

async function extractTriples(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await writePreamble(req, reply, "ExtractCanonicalTriples");
  const problemId = (req.params as { problemId: string }).problemId;
  const parsed = ExtractBody.safeParse(req.body ?? {});
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error.message);

  const now = new Date();
  const extraction = await extractCanonicalTriples(parsed.data.statement);
  const method = parsed.data.extractionMethod ?? extraction.extractionMethod;
  const candidates = extraction.candidates;
  const rows = candidates.map((c) => ({
    id: randomUUID(),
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
    version: 1,
  }));
  const inserted = rows.length ? await ANY(db.insert(canonicalTripleCandidates)).values(rows).returning() : [];
  reply.code(201);
  return { items: (inserted as Record<string, unknown>[]).map(serializeRow), count: inserted.length };
}

async function resolveTripleCandidate(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await writePreamble(req, reply, "ResolveCanonicalTripleCandidate");
  const id = (req.params as { id: string }).id;
  const parsed = ResolveBody.safeParse(req.body ?? {});
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error.message);

  const updated = await db.transaction(async (tx) => {
    const found = await ANY(tx.select().from(canonicalTripleCandidates))
      .where(eq(canonicalTripleCandidates.id, id))
      .limit(1);
    if (!found.length) throw new DomainError("not_found", "canonical triple candidate not found");
    const row = found[0] as Record<string, unknown>;
    if (row.status !== "pending") {
      throw new DomainError("invalid_state_transition", `canonical triple candidate ${id} is already ${String(row.status)}`);
    }

    let appliedAt: Date | null = null;
    if (parsed.data.outcome === "accepted") {
      if (row.sourceTable === "claims" && row.sourceId) {
        const r = await ANY(tx.update(claims))
          .set({
            subject: row.subject,
            predicate: row.predicate,
            object: row.object ?? null,
            updatedAt: new Date(),
            version: sql`${claims.version} + 1`,
          })
          .where(eq(claims.id, row.sourceId as string))
          .returning();
        if (!r.length) throw new DomainError("not_found", "source claim not found");
        appliedAt = new Date();
      } else if (row.sourceTable === "facts" && row.sourceId) {
        const r = await ANY(tx.update(facts))
          .set({
            subject: row.subject,
            predicate: row.predicate,
            object: row.object ?? null,
            updatedAt: new Date(),
            version: sql`${facts.version} + 1`,
          })
          .where(eq(facts.id, row.sourceId as string))
          .returning();
        if (!r.length) throw new DomainError("not_found", "source fact not found");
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
  return serializeRow(updated);
}

async function loadAxioms(problemId: string): Promise<OntologyAxiomInput[]> {
  const [axioms, entEq, propEq] = await Promise.all([
    ANY(db.select().from(ontologyAxioms)).where(eq(ontologyAxioms.problemId, problemId)),
    ANY(db.select().from(entityEquivalences)).where(eq(entityEquivalences.problemId, problemId)),
    ANY(db.select().from(propertyEquivalences)).where(eq(propertyEquivalences.problemId, problemId)),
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
  const axioms = await loadAxioms(problemId);
  const { reasoner, inferences } = await runOwlReasoner(axioms);
  const inserted: Record<string, unknown>[] = [];
  for (const i of inferences) {
    const existing = await ANY(db.select().from(reasoningInferences))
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
    const rows = await ANY(db.insert(reasoningInferences))
      .values({
        id: randomUUID(),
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
  reply.code(201);
  return { reasoner, items: inserted.map(serializeRow), count: inserted.length };
}

async function resolveInference(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await writePreamble(req, reply, "ResolveReasoningInference");
  const id = (req.params as { id: string }).id;
  const parsed = ResolveBody.safeParse(req.body ?? {});
  if (!parsed.success) throw new DomainError("validation_failed", parsed.error.message);

  const updated = await db.transaction(async (tx) => {
    const found = await ANY(tx.select().from(reasoningInferences))
      .where(eq(reasoningInferences.id, id))
      .limit(1);
    if (!found.length) throw new DomainError("not_found", "reasoning inference not found");
    const row = found[0] as Record<string, unknown>;
    if (row.status !== "pending") {
      throw new DomainError("invalid_state_transition", `reasoning inference ${id} is already ${String(row.status)}`);
    }

    let propagatedToTable: string | null = null;
    let propagatedToId: string | null = null;
    if (parsed.data.outcome === "accepted") {
      if (row.inferenceType === "entity_equivalence") {
        const created = await ANY(tx.insert(entityEquivalences))
          .values({
            id: randomUUID(),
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
  return serializeRow(updated);
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  const obj = { type: "object", additionalProperties: true };
  paths["/problems/{problemId}/reasoning/extract"] = {
    post: {
      operationId: "ExtractCanonicalTriples",
      summary: "Extract advisory canonical-triple candidates from text (FRAME Phase 2)",
      tags: ["reasoning"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      requestBody: { required: true, content: { "application/json": { schema: obj } } },
      responses: {
        "201": { description: "Candidates created", content: { "application/json": { schema: obj } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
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
      requestBody: { required: true, content: { "application/json": { schema: obj } } },
      responses: {
        "200": { description: "Resolved", content: { "application/json": { schema: obj } } },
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
      responses: {
        "201": { description: "Inferences created", content: { "application/json": { schema: obj } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
      },
    },
  };
  paths["/reasoning-inferences/{id}/resolve"] = {
    post: {
      operationId: "ResolveReasoningInference",
      summary: "Accept or reject an inference; accepted outputs are propagated to SQL",
      tags: ["reasoning"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: { required: true, content: { "application/json": { schema: obj } } },
      responses: {
        "200": { description: "Resolved", content: { "application/json": { schema: obj } } },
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
