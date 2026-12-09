// POST /problems/:id/sweep — the enumeration sweep (ADR-0009, FRAME-VISION
// Enumeration / `proved_now`).
//
// One pass, three acts:
//   1. RE-VERIFY: every quotation with a sourceLocator that was previously
//      resolved is re-checked against its live source (same law as
//      /quotations/{id}/resolve: an unreachable source records NOTHING and is
//      reported, never silently skipped).
//   2. DEMOTE: the depends_on DAG is traversed (planSweepDemotions) and every
//      VRF/DRV claim whose justification reaches a refuted/superseded node is
//      demoted to OPN. This is a SYSTEM DERIVATION, not an authored
//      transition — the ADR-0003 matrix still forbids clients writing
//      VRF→OPN; the precedent is recomputeProblemVerdict. Each demotion mints
//      a GT-3 gate record (the derivation is itself evidence-gated) and a
//      ClaimDemoted event.
//   3. RECORD: when a frameSessionId is supplied, every demoted claim gets a
//      contested SessionAssessment on that session (Phase 1 machinery) — the
//      sweep reopens claims for the session, it does not bury the fact.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { currentDb } from "../../generated/db.js";
import {
  citations,
  claimRelationships,
  claims,
  evidence,
  frameSessions,
  justificationSets,
  gateRecords,
  obstructions,
  problems,
  quotations,
  sessionAssessments,
  trials,
} from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod } from "../errors/validation.js";
import { planSweepDemotions, type SweepDemotion } from "../../domain/sweep.js";
import { recordSystemClaimMutation } from "../audit/system-audit.js";
import { recomputeProblemVerdict } from "./verdict.js";
import { millis } from "../../domain/time.js";
import { canaryLint, unlinkedExecutionEvidence } from "../../domain/execution-provenance.js";
import { falsifierErrors, findPotentialConflicts } from "../../domain/frame-core.js";
import { sourceLocatorSchema } from "../../domain/source-locator.js";
import { fetchSourceSpan, quotationBodyMatchesSpan, SourceResolverError } from "../../infrastructure/source-resolver.js";
import { tenantSourceOptions } from "../quotations/tenant-source-config.js";
import { ANY, WRITE_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";

const bodySchema = z
  .object({ frameSessionId: z.string().min(1).optional(), weakestLink: z.boolean().optional(), budget: z.number().int().min(0).optional() })
  .strict();

interface QuotationRecheck {
  quotationId: string;
  ref: string;
  match: boolean;
  previousMatch: boolean | null;
  digest: string;
  gateRecordId: string;
}

async function sweepProblem(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "SweepProblem");
  const problemId = (req.params as { id: string }).id;
  const parsedBody = bodySchema.safeParse(req.body ?? {});
  if (!parsedBody.success) throw validationErrorFromZod(parsedBody.error);
  const frameSessionId = parsedBody.data.frameSessionId;
  const weakestLink = parsedBody.data.weakestLink === true;
  const budget = parsedBody.data.budget;

  // Phase A (tenant txn): load everything the sweep reasons over.
  const loaded = await withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const problemRows = await db.select().from(problems).where(eq(problems.id, problemId)).limit(1);
    if (!problemRows.length) throw Errors.notFound({ resource: "Problem", id: problemId });
    enforceTenant(String(problemRows[0].tenantId), req.tenant as NonNullable<typeof req.tenant>);
    if (frameSessionId) {
      const sessionRows = await db.select().from(frameSessions).where(eq(frameSessions.id, frameSessionId)).limit(1);
      if (!sessionRows.length) throw Errors.notFound({ resource: "FrameSession", id: String(frameSessionId), path: "/frameSessionId" });
      if (String(sessionRows[0].problemId) !== problemId) {
        throw Errors.validationFailed("frameSessionId must belong to the swept problem", [
          { path: "/frameSessionId", value: frameSessionId, rule: "session-problem-mismatch" },
        ]);
      }
    }
    const claimRows = await db.select().from(claims).where(eq(claims.problemId, problemId));
    const relationshipRows = await db
      .select()
      .from(claimRelationships)
      .where(eq(claimRelationships.problemId, problemId));
    const quotationRows = await db.select().from(quotations).where(eq(quotations.problemId, problemId));
    const obstructionRows = await db.select().from(obstructions).where(eq(obstructions.problemId, problemId));
    const evidenceRows = await db.select().from(evidence).where(eq(evidence.problemId, problemId));
    const citationRows = await db.select().from(citations).where(eq(citations.problemId, problemId));
    const justificationRows = await db.select().from(justificationSets).where(eq(justificationSets.problemId, problemId));
    // ADR-0033: the sweep reports on verifiers, so it has to read them.
    const trialRows = await db.select().from(trials).where(eq(trials.problemId, problemId));
    return {
      tenantId: String(problemRows[0].tenantId),
      claims: claimRows as Array<Record<string, unknown>>,
      relationships: relationshipRows as Array<Record<string, unknown>>,
      quotations: (quotationRows as Array<Record<string, unknown>>).filter(
        (q) => q.sourceLocator != null && q.resolvedAt != null,
      ),
      obstructions: obstructionRows as Array<Record<string, unknown>>,
      evidence: evidenceRows as Array<Record<string, unknown>>,
      citations: citationRows as Array<Record<string, unknown>>,
      justificationSets: justificationRows as Array<Record<string, unknown>>,
      trials: trialRows as Array<Record<string, unknown>>,
    };
  });

  // Phase B (no txn): re-run the resolvable verifiers. External calls never
  // hold a transaction open; an unreachable source records nothing.
  const rechecks: QuotationRecheck[] = [];
  let unreachable = 0;
  // ADR-0013: rechecks run oldest-verification-first so a budgeted sweep
  // naturally resumes — what it re-stamps sorts last next time. The budget
  // bounds EXTERNAL verification work only; structural derivation below is
  // always complete (partial coverage is reported, never silent).
  const orderedQuotations = [...loaded.quotations].sort(
    (a, b) => new Date(String(a.resolvedAt)).getTime() - new Date(String(b.resolvedAt)).getTime(),
  );
  const toRecheck = budget === undefined ? orderedQuotations : orderedQuotations.slice(0, budget);
  // Tenant-configured source endpoints win over the env hooks (one lookup
  // per sweep, not per quotation).
  const sourceOptions = toRecheck.length > 0 ? await tenantSourceOptions(loaded.tenantId) : {};
  const quotationsSkipped = orderedQuotations.length - toRecheck.length;
  for (const quotation of toRecheck) {
    const locator = sourceLocatorSchema.safeParse(quotation.sourceLocator);
    if (!locator.success) continue; // pre-tightening rows: not re-checkable, not countable as unreachable
    try {
      const span = await fetchSourceSpan(locator.data, sourceOptions);
      rechecks.push({
        quotationId: String(quotation.id),
        ref: span.ref,
        match: quotationBodyMatchesSpan(String(quotation.body), span.text),
        previousMatch: quotation.resolvedMatch == null ? null : Boolean(quotation.resolvedMatch),
        digest: span.digest,
        gateRecordId: randomUUID(),
      });
    } catch (error) {
      if (error instanceof SourceResolverError) {
        unreachable += 1;
        continue;
      }
      throw error;
    }
  }

  // Phase C (pure): plan the structural demotions; flag stale defeat edges
  // (ADR-0008 §2.5 — a defeat whose target is no longer a barrier is inert in
  // derivation; the sweep REPORTS it, it never mutates obstructions).
  const severityById = new Map(loaded.obstructions.map((o) => [String(o.id), String(o.severity)]));
  const staleDefeats: Array<{ obstructionId: string; targetId: string; targetSeverity: string }> = [];
  for (const o of loaded.obstructions) {
    if (o.severity !== "Bypass" && o.severity !== "OpenBypass") continue;
    for (const target of (Array.isArray(o.defeats) ? o.defeats : []) as string[]) {
      const targetSeverity = severityById.get(target);
      if (targetSeverity !== undefined && targetSeverity !== "Blocking" && targetSeverity !== "Partial") {
        staleDefeats.push({ obstructionId: String(o.id), targetId: target, targetSeverity });
      }
    }
  }

  const demotions: SweepDemotion[] = planSweepDemotions({
    claims: loaded.claims.map((c) => ({
      id: String(c.id),
      qualityStatus: String(c.qualityStatus),
      lifecycleStatus: c.lifecycleStatus == null ? null : String(c.lifecycleStatus),
    })),
    relationships: loaded.relationships.map((r) => ({
      fromClaimId: String(r.fromClaimId),
      toClaimId: String(r.toClaimId),
      type: String(r.type),
    })),
    justificationSets: loaded.justificationSets.map((j) => ({
      id: String(j.id),
      claimId: String(j.claimId),
      members: (Array.isArray(j.members) ? j.members : []).map(String),
    })),
  }, { weakestLink });

  const voidedSupportDemotions = new Set<string>();

  // ADR-0011: a claim whose every supporting evidence row is voided has no
  // admissible support left — demote (to OPN, never RFT). Claims with zero
  // evidence rows are left alone: absence of rows is not a voiding event.
  const plannedIds = new Set(demotions.map((d) => d.claimId));
  const supportByClaim = new Map<string, { valid: number; voidedIds: string[] }>();
  for (const row of loaded.evidence) {
    if (row.supports !== true) continue;
    const claimId = String(row.claimId);
    const entry = supportByClaim.get(claimId) ?? { valid: 0, voidedIds: [] };
    if (String(row.lifecycle) === "voided") entry.voidedIds.push(String(row.id));
    else entry.valid += 1;
    supportByClaim.set(claimId, entry);
  }
  for (const claim of loaded.claims) {
    const id = String(claim.id);
    if (plannedIds.has(id)) continue;
    const quality = String(claim.qualityStatus);
    if (quality !== "VRF" && quality !== "DRV") continue;
    const support = supportByClaim.get(id);
    if (support && support.valid === 0 && support.voidedIds.length > 0) {
      demotions.push({ claimId: id, from: quality, to: "OPN", causes: support.voidedIds.sort() });
      // ADR-0026 (A3): the audit row names the law that forced the demotion,
      // and the two causes are different laws — a collapsed justification is
      // the verification law recomputed, a voided support is the evidence
      // lifecycle. Recording one label for both would make the audit trail
      // unqueryable by cause, which is the only question worth asking of it.
      voidedSupportDemotions.add(id);
      plannedIds.add(id);
    }
  }

  // ADR-0011 lints — reported, never mutated.
  const falsifierLint = {
    missing: loaded.claims.filter((c) => c.falsifier == null).length,
    vacuous: loaded.claims
      .filter((c) => c.falsifier != null && falsifierErrors(String(c.statement ?? ""), String(c.falsifier)).length > 0)
      .map((c) => String(c.id))
      .sort(),
  };
  const uncertifiedNegatives = loaded.evidence
    .filter(
      (row) =>
        row.supports === false &&
        String(row.lifecycle) !== "voided" &&
        row.certificateRef == null &&
        row.certificateManifestRoot == null,
    )
    .map((row) => String(row.id))
    .sort();
  const unreadCitations = loaded.citations.filter((c) => c.readAt == null).length;

  // ADR-0033 lints — reported, never mutated, exactly like the ADR-0011 pair
  // above. FRAME-VISION preserves "the PATH that produced the conclusion"; these
  // are the two places that path can be broken without anything noticing.
  //
  // Neither gates. Back-dated evidence, imports and citations legitimately have
  // no execution, and making a battery-less verifier demote everything it proved
  // would retroactively unsupport every trial ever recorded. Record, measure,
  // then decide — the vision's own rule for what it cannot make unrepresentable.
  const unlinkedExecution = unlinkedExecutionEvidence(
    loaded.evidence.map((row) => ({
      id: String(row.id),
      evidenceType: row.evidenceType == null ? null : String(row.evidenceType),
      trialId: row.trialId == null ? null : String(row.trialId),
      lifecycle: row.lifecycle == null ? null : String(row.lifecycle),
    })),
  );
  const canaryBatteries = canaryLint(
    loaded.trials.map((row) => ({ id: String(row.id), canaries: row.canaries })),
  );
  const potentialConflicts = findPotentialConflicts(
    loaded.claims.map((c) => ({
      id: String(c.id),
      subject: c.subject == null ? null : String(c.subject),
      predicate: c.predicate == null ? null : String(c.predicate),
      object: c.object == null ? null : String(c.object),
    })),
    loaded.relationships
      .filter((r) => String(r.type) === "contradicts")
      .map((r) => [String(r.fromClaimId), String(r.toClaimId)] as [string, string]),
  );

  // Phase D (tenant txn): apply everything atomically.
  const sweptAt = new Date();
  const contested: string[] = [];
  await withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    for (const recheck of rechecks) {
      await db.insert(gateRecords).values({
        id: recheck.gateRecordId,
        tenantId: loaded.tenantId,
        problemId,
        gate: "GT-4",
        tool: "TL:STO",
        query: `${recheck.ref} ⊇ quotation ${recheck.quotationId}? (sweep re-verification)`,
        result: `${recheck.match ? "match" : "mismatch"} (span sha256 ${recheck.digest.slice(0, 12)}…)`,
        producesEvidence: "E:REF",
        createdAt: sweptAt,
      });
      await db
        .update(quotations)
        .set({ resolvedAt: sweptAt, resolvedMatch: recheck.match, resolvedDigest: recheck.digest, updatedAt: sweptAt })
        .where(eq(quotations.id, recheck.quotationId));
    }

    for (const demotion of demotions) {
      await db.insert(gateRecords).values({
        id: randomUUID(),
        tenantId: loaded.tenantId,
        problemId,
        gate: "GT-3",
        tool: "TL:STO",
        query: `proved_now for claim ${demotion.claimId}? failing justification: {${demotion.causes.join(", ")}}`,
        result: `demoted ${demotion.from}→OPN (enumeration sweep, proved_now)`,
        producesEvidence: "E:DRV",
        createdAt: sweptAt,
      });
      await db
        .update(claims)
        .set({ qualityStatus: "OPN", updatedAt: sweptAt })
        .where(eq(claims.id, demotion.claimId));
      // ADR-0026 (A3): the hole this closes. Until now this demotion wrote a
      // gate record and an event and left NOTHING in the audit log — the one
      // table that answers "who changed this claim". A system-derived mutation
      // with no audit row is an audit trail with a hole exactly where the
      // system acts.
      const byVoidedSupport = voidedSupportDemotions.has(demotion.claimId);
      await recordSystemClaimMutation(
        {
          claimId: demotion.claimId,
          tenantId: loaded.tenantId,
          actor: "sweep",
          axis: "quality",
          law: byVoidedSupport ? "ADR-0011:evidence-lifecycle" : "C2",
          previousQualityStatus: demotion.from,
          newQualityStatus: "OPN",
          reason: byVoidedSupport
            ? `enumeration sweep: every supporting evidence row is voided {${demotion.causes.join(", ")}} — no admissible support remains`
            : `enumeration sweep: justification reaches refuted/superseded {${demotion.causes.join(", ")}}`,
          metadata: { causes: demotion.causes, problemId, trigger: "sweep" },
          changedAt: sweptAt,
        },
        db as never,
      );
      await enqueueEvent(
        "ClaimDemoted",
        { claimId: demotion.claimId, problemId, from: demotion.from, to: demotion.to, causes: demotion.causes },
        loaded.tenantId,
        db,
      );
      if (frameSessionId) {
        const existing = await db
          .select({ id: sessionAssessments.id })
          .from(sessionAssessments)
          .where(and(eq(sessionAssessments.frameSessionId, frameSessionId), eq(sessionAssessments.claimId, demotion.claimId)));
        if ((existing as Array<{ id: string }>).length === 0) {
          await db.insert(sessionAssessments).values({
            id: randomUUID(),
            tenantId: loaded.tenantId,
            frameSessionId,
            claimId: demotion.claimId,
            disposition: "contested",
            rationale: `enumeration sweep: justification reaches refuted/superseded {${demotion.causes.join(", ")}}`,
            createdAt: sweptAt,
            updatedAt: sweptAt,
            version: 1,
          });
        }
        contested.push(demotion.claimId);
      }
    }

    // ADR-0013: the sweep IS the revalidation.
    //
    // ADR-0022 (S5) splits that into two facts that used to be one:
    //   • `claims.dirty` — problem-level "unsettled since the last sweep".
    //     Still cleared here; its meaning is unchanged.
    //   • `claims.dirtiedAt` — WHEN the claim last changed. No longer nulled:
    //     it is a monotonic marker every session compares its own watermark
    //     against. Clearing it would erase the evidence other sessions need.
    await db
      .update(claims)
      .set({ dirty: false })
      .where(eq(claims.problemId, problemId));

    // Only the SWEEPING session advances. Previously this clear was
    // problem-wide, so agent A's sweep silently emptied agent B's review queue
    // and nothing told B it had happened.
    //
    // The watermark is placed one millisecond past the NEWEST change this sweep
    // actually revalidated, not simply at `sweptAt`. Timestamps have
    // millisecond resolution, so a change landing in the same millisecond as
    // the sweep would otherwise be ambiguous — and the two errors are not
    // symmetric: re-showing a revalidated claim costs a look, hiding a changed
    // one is the defect. This makes "covered by my sweep" strictly decidable.
    if (frameSessionId) {
      const newest = loaded.claims.reduce((max, claim) => {
        const at = (claim as { dirtiedAt?: unknown }).dirtiedAt;
        if (at == null) return max;
        return Math.max(max, millis(at));
      }, sweptAt.getTime());
      await db
        .update(frameSessions)
        .set({ revalidatedAt: new Date(newest + 1), updatedAt: sweptAt })
        .where(eq(frameSessions.id, frameSessionId));
    }

    // ADR-0035: the verdict reads its clauses through their claims, so a sweep
    // that demoted a bound claim has moved it. Re-deriving here unconditionally
    // (it writes nothing when nothing changed) is also how a problem whose
    // verdict predates the binding rule converges on it: the sweep is the
    // revalidation.
    await recomputeProblemVerdict(problemId, db, { trigger: "sweep", onlyIfChanged: true });

    await enqueueEvent(
      "SweepCompleted",
      {
        problemId,
        demotions: demotions.length,
        quotationsRechecked: rechecks.length,
        quotationsMismatched: rechecks.filter((r) => !r.match).length,
        quotationsUnreachable: unreachable,
        ...(frameSessionId ? { frameSessionId } : {}),
      },
      loaded.tenantId,
      db,
    );
  });

  reply.code(200);
  return {
    problemId,
    ...(frameSessionId ? { frameSessionId } : {}),
    demotions,
    contested,
    staleDefeats,
    falsifiers: falsifierLint,
    uncertifiedNegatives,
    unreadCitations,
    unlinkedExecutionEvidence: unlinkedExecution,
    canaryBatteries,
    potentialConflicts,
    coverage: quotationsSkipped > 0 ? "partial" : "full",
    frontier: { quotationsRemaining: quotationsSkipped },
    quotations: {
      rechecked: rechecks.length + unreachable,
      matched: rechecks.filter((r) => r.match).length,
      mismatched: rechecks.filter((r) => !r.match).length,
      unreachable,
    },
    sweptAt: sweptAt.toISOString(),
  };
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;
  components["SweepResult"] = {
    type: "object",
    required: ["problemId", "demotions", "contested", "staleDefeats", "falsifiers", "uncertifiedNegatives", "unreadCitations", "potentialConflicts", "coverage", "frontier", "quotations", "sweptAt"],
    properties: {
      problemId: { type: "string" },
      frameSessionId: { type: "string" },
      demotions: {
        type: "array",
        items: {
          type: "object",
          required: ["claimId", "from", "to", "causes"],
          properties: {
            claimId: { type: "string" },
            from: { type: "string" },
            to: { type: "string", enum: ["OPN"] },
            causes: { type: "array", items: { type: "string" } },
          },
        },
      },
      contested: { type: "array", items: { type: "string" } },
      falsifiers: {
        type: "object",
        description: "ADR-0011 falsifier lint: claims without a falsifier, and falsifiers found vacuous.",
        required: ["missing", "vacuous"],
        properties: {
          missing: { type: "integer" },
          vacuous: { type: "array", items: { type: "string" } },
        },
      },
      uncertifiedNegatives: {
        type: "array",
        description: "Valid negative evidence lacking a certificate — first candidates for backfill (ADR-0011).",
        items: { type: "string" },
      },
      unreadCitations: { type: "integer", description: "Citations never marked read — pointers, not evidence (ADR-0011)." },
      potentialConflicts: {
        type: "array",
        description: "ADR-0014 mechanical contradiction candidates: same subject+predicate, differing objects, not yet linked by a contradicts edge.",
        items: {
          type: "object",
          required: ["claimIds", "subject", "predicate"],
          properties: {
            claimIds: { type: "array", items: { type: "string" } },
            subject: { type: "string" },
            predicate: { type: "string" },
          },
        },
      },
      coverage: {
        type: "string",
        enum: ["full", "partial"],
        description: "ADR-0013: partial when the budget ended before every recheck ran — never reported as full.",
      },
      frontier: {
        type: "object",
        required: ["quotationsRemaining"],
        properties: { quotationsRemaining: { type: "integer" } },
        description: "What a budgeted run did not reach; the next sweep takes it first.",
      },
      staleDefeats: {
        type: "array",
        description: "Defeat edges whose target is no longer a barrier (ADR-0008 §2.5) — reported, never mutated.",
        items: {
          type: "object",
          required: ["obstructionId", "targetId", "targetSeverity"],
          properties: {
            obstructionId: { type: "string" },
            targetId: { type: "string" },
            targetSeverity: { type: "string" },
          },
        },
      },
      quotations: {
        type: "object",
        required: ["rechecked", "matched", "mismatched", "unreachable"],
        properties: {
          rechecked: { type: "integer" },
          matched: { type: "integer" },
          mismatched: { type: "integer" },
          unreachable: { type: "integer" },
        },
      },
      sweptAt: { type: "string", format: "date-time" },
    },
  };
  paths["/problems/{id}/sweep"] = {
    post: {
      operationId: "SweepProblem",
      summary: "Enumeration sweep: re-verify, traverse depends_on, demote what no longer holds",
      description:
        "ADR-0009 (FRAME-VISION Enumeration / proved_now). Re-resolves every previously resolved " +
        "quotation against its live source (unreachable sources are reported and record nothing), " +
        "then traverses the depends_on DAG and demotes every VRF/DRV claim whose justification " +
        "reaches a refuted or superseded claim — a SYSTEM DERIVATION (GT-3 gate record per " +
        "demotion + ClaimDemoted event); the authored transition matrix still forbids clients " +
        "writing VRF→OPN. Pass frameSessionId to record every demotion as a contested " +
        "session-assessment on that session ('the sweep reopens, it does not bury'). Idempotent " +
        "on a healthy ledger: a second sweep reports zero demotions.",
      tags: ["Problem"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: false,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                frameSessionId: { type: "string" },
                budget: {
                  type: "integer",
                  minimum: 0,
                  description:
                    "ADR-0013: bound the EXTERNAL re-verification work (quotation rechecks) for this run. Structural derivation always runs fully. Oldest verifications are rechecked first, so repeated budgeted sweeps naturally cover everything.",
                },
                weakestLink: {
                  type: "boolean",
                  description:
                    "ADR-0010 opt-in cap: a claim may never exceed its weakest required dependency (VRF needs all deps VRF; DRV needs VRF/DRV), applied to a fixpoint. Default false — retroactive enforcement is deliberate, never implicit.",
                },
              },
              additionalProperties: false,
            },
          },
        },
      },
      responses: {
        "200": {
          description: "The sweep report",
          content: { "application/json": { schema: { $ref: "#/components/schemas/SweepResult" } } },
        },
        "404": { description: "Unknown problem or frame session" },
      },
    },
  };
}

export function registerSweepRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("SweepProblem", WRITE_ROLES);
  app.post("/problems/:id/sweep", sweepProblem);
  injectOpenApi();
}
