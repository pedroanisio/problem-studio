import { asc, eq, inArray } from "drizzle-orm";
import { Errors } from "./errors/factories.js";

import {
  agents,
  claimRelationships,
  claims,
  clauses,
  clauseStatusUpdates,
  constructions,
  evidence,
  facts,
  formalModels,
  frameSessions,
  gateRecords,
  obstructions,
  observations,
  problems,
  proposedTrials,
  reductions,
  statusCorrections,
  structuralScans,
  trials,
  watchConditions,
  works,
} from "../generated/db/schema.js";
import { frameConfidenceLevel, frameLifecycleLabel, type QualityStatus, type LifecyclePhase } from "../domain/frame-core.js";

const ANY = (x: unknown) => x as any;
const SYNTHETIC_WORK_ID = "work:frame-in-session";

export interface FrameArchive {
  problem: Record<string, unknown>;
  agents: Record<string, unknown>[];
  works: Record<string, unknown>[];
  claims: Record<string, unknown>[];
  claimRelationships: Record<string, unknown>[];
  evidence: Record<string, unknown>[];
  facts: Record<string, unknown>[];
  clauses: Record<string, unknown>[];
  clauseStatusUpdates: Record<string, unknown>[];
  constructions: Record<string, unknown>[];
  obstructions: Record<string, unknown>[];
  reductions: Record<string, unknown>[];
  formalModels: Record<string, unknown>[];
  frameSessions: Record<string, unknown>[];
  proposedTrials: Record<string, unknown>[];
  statusCorrections: Record<string, unknown>[];
  trials: Record<string, unknown>[];
  gateRecords: Record<string, unknown>[];
  structuralScans: Record<string, unknown>[];
  watchConditions: Record<string, unknown>[];
  observations: Record<string, unknown>[];
  archiveExtras: Record<string, unknown>;
}

const date = (value: unknown, fallback = "2026-06-04T00:00:00.000Z"): Date =>
  new Date(typeof value === "string" ? value : fallback);

const iso = (value: unknown): string => (value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString());

function clean(value: unknown): unknown {
  if (value instanceof Date) return value;
  if (typeof value === "string") return value.replace(/\\/g, "∖");
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, nested]) => [key, clean(nested)]));
  }
  return value;
}

function row(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === "tenantId" && value == null) continue;
    const cleaned = clean(value);
    if (cleaned instanceof Date) out[key] = cleaned.toISOString();
    else if (Array.isArray(cleaned)) out[key] = cleaned.map((item) => (item instanceof Date ? item.toISOString() : item));
    else out[key] = cleaned;
  }
  return out;
}

function sorted(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map(row).sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

function contextWithArchiveExtras(source: Record<string, any>, workIds: string[], agentIds: string[]): Record<string, unknown> {
  const { context } = source.problem;
  return {
    ...(context && typeof context === "object" ? context : {}),
    frameArchive: {
      sourceFormat: "problem-studio-v3",
      workIds,
      agentIds,
      sessionSummaryTrials: source.sessionSummaryTrials ?? [],
      constructionFrontier: source.constructionFrontier ?? [],
      directionFrontier: source.directionFrontier ?? [],
      resumption: source.resumption ?? null,
      statusCorrections: source.statusCorrections ?? [],
      nextDirectionFrontier: source.nextDirectionFrontier ?? [],
      attackRanking: source.attackRanking ?? [],
      confidence: source._confidence ?? null,
      monitor: source._monitor ?? null,
      rawObservations: source.observations ?? [],
    },
  };
}

function mapAgent(agent: Record<string, any>): Record<string, unknown> {
  const kind = String(agent.kind ?? "ai");
  return {
    id: agent.id,
    type: kind === "human" ? "human" : "ai_model",
    name: agent.name,
    status: "active",
    credentials: { frameKind: kind, model: agent.model ?? null },
    modelVersion: agent.model ?? null,
    firstSeen: date(agent.createdAt),
    lastSeen: date(agent.updatedAt ?? agent.createdAt),
    createdAt: date(agent.createdAt),
    updatedAt: date(agent.updatedAt ?? agent.createdAt),
    version: agent.version ?? 1,
  };
}

function mapProblem(source: Record<string, any>, workIds: string[]): Record<string, unknown> {
  const p = source.problem;
  const agentIds = (source.agents ?? []).map((agent: Record<string, any>) => String(agent.id));
  return {
    id: p.id,
    title: p.title,
    domain: p.domain,
    target: p.target,
    statement: p.statement ?? null,
    context: contextWithArchiveExtras(source, workIds, agentIds),
    problemVerdict: p.problemVerdict ?? "V:UNA",
    verdictConfidence: String(p.verdictConfidence ?? 0),
    verdictBasis: p.verdictBasis ?? null,
    createdAt: date(p.createdAt),
    updatedAt: date(p.updatedAt),
    version: p.version ?? 1,
  };
}

function mapClaim(claim: Record<string, any>): Record<string, unknown> {
  const qualityStatus = (claim.qualityStatus ?? "ASR") as QualityStatus;
  const lifecyclePhase = (claim.lifecyclePhase ?? "ACT") as LifecyclePhase;
  return {
    id: claim.id,
    problemId: claim.problemId,
    agentId: claim.agentId,
    statement: claim.statement,
    formalExpression: claim.formalExpression ?? null,
    domainContext: claim.domainContext,
    kind: claim.kind,
    qualityStatus,
    lifecyclePhase,
    lifecycleStatus: frameLifecycleLabel({ qualityStatus, lifecyclePhase }),
    // ADR-0035: derived, never read back — a stored band can predate the mapping.
    confidenceLevel: frameConfidenceLevel(qualityStatus),
    claimedAt: date(claim.createdAt),
    createdAt: date(claim.createdAt),
    updatedAt: date(claim.updatedAt ?? claim.createdAt),
    version: claim.version ?? 1,
  };
}

function mapWork(work: Record<string, any>): Record<string, unknown> {
  return {
    id: work.id,
    kind: work.kind,
    title: work.title,
    authorsFreeText: work.authorsFreeText ?? [],
    year: work.year ?? null,
    venue: work.venue ?? null,
    doi: work.doi ?? null,
    url: work.url ?? null,
    authority: work.authority ?? null,
    peerReview: work.peerReview ?? (work.kind === "preprint" ? "preprint" : null),
    createdAt: date(work.createdAt),
    updatedAt: date(work.updatedAt ?? work.createdAt),
    version: work.version ?? 1,
  };
}

function syntheticWork(): Record<string, unknown> {
  return {
    id: SYNTHETIC_WORK_ID,
    kind: "software",
    title: "FRAME in-session computation and artifact evidence",
    authorsFreeText: ["FRAME archive importer"],
    year: 2026,
    venue: null,
    doi: null,
    url: null,
    authority: "problem-studio-v3 archive",
    peerReview: "unpublished",
    createdAt: date("2026-06-04T00:00:00Z"),
    updatedAt: date("2026-06-04T00:00:00Z"),
    version: 1,
  };
}

function mapEvidence(ev: Record<string, any>, index: number): Record<string, unknown> {
  return {
    id: ev.id ?? `evidence:hadamard-668:${index}`,
    problemId: ev.problemId,
    claimId: ev.claimId,
    workId: ev.workId ?? SYNTHETIC_WORK_ID,
    supports: ev.supports ?? true,
    kind: ev.kind ?? "observation",
    evidenceType: ev.evidenceType ?? "E:HEU",
    extractedText: ev.extractedText ?? ev.note ?? ev.statement ?? "archive evidence",
    addedByAgentId: ev.addedByAgentId ?? "agent:source-file",
    addedAt: date(ev.addedAt ?? ev.createdAt),
    note: ev.note ?? null,
    version: ev.version ?? 1,
  };
}

function mapFact(fact: Record<string, any>): Record<string, unknown> {
  return {
    id: fact.id,
    problemId: fact.problemId,
    claimId: fact.claimId ?? null,
    statement: fact.statement,
    formalExpression: fact.formalExpression ?? null,
    domainContext: fact.domainContext,
    kind: fact.kind,
    epistemicCategory: fact.epistemicCategory ?? null,
    derivedFromFactIds: fact.derivedFromFactIds ?? [],
    provisional: fact.provisional ?? false,
    truthValue: fact.truthValue ?? "unknown",
    authority: fact.authority ?? null,
    sourceDescription: fact.sourceDescription ?? null,
    subject: fact.subject ?? null,
    predicate: fact.predicate ?? null,
    object: fact.object ?? null,
    createdAt: date(fact.createdAt),
    updatedAt: date(fact.updatedAt ?? fact.createdAt),
    version: fact.version ?? 1,
  };
}

function passthroughWithDates(item: Record<string, any>): Record<string, unknown> {
  return {
    ...item,
    createdAt: date(item.createdAt),
    updatedAt: item.updatedAt ? date(item.updatedAt) : undefined,
    version: item.version ?? 1,
  };
}

function withoutUndefined(item: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined));
}

export function canonicalizeFrameArchive(source: Record<string, any>): FrameArchive {
  const sourceWorks = (source.works ?? []).map(mapWork);
  const needsSyntheticWork = (source.evidence ?? []).some((ev: Record<string, any>) => !ev.workId);
  const worksOut = needsSyntheticWork ? [...sourceWorks, syntheticWork()] : sourceWorks;
  const workIds = worksOut.map((work: Record<string, unknown>) => String(work.id));
  const rawObservations = source.observations ?? [];

  return {
    problem: mapProblem(source, workIds),
    agents: (source.agents ?? []).map(mapAgent),
    works: worksOut,
    claims: (source.claims ?? []).map(mapClaim),
    claimRelationships: (source.claimRelationships ?? []).map((rel: Record<string, any>) => withoutUndefined(passthroughWithDates(rel))),
    evidence: (source.evidence ?? []).map(mapEvidence),
    facts: (source.facts ?? []).map(mapFact),
    clauses: (source.clauses ?? []).map((clause: Record<string, any>) => withoutUndefined(passthroughWithDates(clause))),
    clauseStatusUpdates: (source.clauseStatusUpdates ?? []).map((update: Record<string, any>) => ({
      id: update.id,
      clauseId: update.clauseId,
      previousStatus: update.previousStatus ?? null,
      status: update.status,
      evidence: update.evidence ?? null,
      toolRef: update.toolRef ?? null,
      note: update.note ?? null,
      at: date(update.at),
      createdAt: date(update.createdAt ?? update.at),
      version: update.version ?? 1,
    })),
    constructions: (source.constructions ?? []).map((construction: Record<string, any>) =>
      withoutUndefined({
        ...passthroughWithDates(construction),
        referenceIds: construction.referenceIds ?? construction.references ?? [],
      }),
    ),
    obstructions: (source.obstructions ?? []).map((obstruction: Record<string, any>) =>
      withoutUndefined(passthroughWithDates(obstruction)),
    ),
    reductions: (source.reductions ?? []).map((reduction: Record<string, any>) =>
      withoutUndefined({
        ...passthroughWithDates(reduction),
        referenceWorkId: reduction.referenceWorkId ?? reduction.reference ?? null,
      }),
    ),
    formalModels: (source.formalModels ?? []).map((model: Record<string, any>) => withoutUndefined(passthroughWithDates(model))),
    frameSessions: source.session
      ? [
          withoutUndefined({
            ...passthroughWithDates(source.session),
            startedAt: date(source.session.startedAt),
          }),
        ]
      : [],
    proposedTrials: (source.proposedTrials ?? []).map((trial: Record<string, any>) => withoutUndefined(passthroughWithDates(trial))),
    statusCorrections: (source.statusCorrections ?? []).map((correction: Record<string, any>) =>
      withoutUndefined(passthroughWithDates(correction)),
    ),
    trials: (source.trials ?? []).map((trial: Record<string, any>) =>
      withoutUndefined({
        ...passthroughWithDates(trial),
        timestamp: date(trial.timestamp),
        frameSessionId: trial.frameSessionId ?? source.session?.id ?? null,
        insights: trial.insights ?? [],
        blockedBy: trial.blockedBy ?? [],
      }),
    ),
    gateRecords: (source.gateRecords ?? []).map((gate: Record<string, any>) => ({
      id: gate.id,
      problemId: gate.problemId,
      sessionId: gate.sessionId ?? null,
      clauseId: gate.clauseId ?? null,
      gate: gate.gate,
      tool: gate.tool,
      query: gate.query,
      result: gate.result,
      producesEvidence: gate.producesEvidence ?? null,
      createdAt: date(gate.createdAt),
      version: gate.version ?? 1,
    })),
    structuralScans: source.structuralScan
      ? [
          withoutUndefined({
            ...passthroughWithDates(source.structuralScan),
            gboAnalysis: source.structuralScan.gboAnalysis ?? [],
          }),
        ]
      : [],
    watchConditions: (source.watchConditions ?? []).map((watch: Record<string, any>) => withoutUndefined(passthroughWithDates(watch))),
    observations: rawObservations.map((observation: Record<string, any>, index: number) => ({
      id: observation.id,
      problemId: observation.problemId,
      watchId: source.watchConditions?.[index]?.id ?? source.watchConditions?.[0]?.id ?? "watch:archive",
      statement: observation.statement,
      evidenceType: observation.evidenceType,
      workId: SYNTHETIC_WORK_ID,
      observedAt: date(observation.observedAt ?? observation.createdAt),
      createdAt: date(observation.createdAt),
      updatedAt: date(observation.updatedAt ?? observation.createdAt),
      version: observation.version ?? 1,
    })),
    archiveExtras: (mapProblem(source, workIds).context as Record<string, unknown>).frameArchive as Record<string, unknown>,
  };
}

async function insertRows(database: any, table: any, rows: Record<string, unknown>[]): Promise<void> {
  if (rows.length) await ANY(database.insert(table)).values(rows.map((item) => clean(item) as Record<string, unknown>));
}

export async function importFrameArchive(database: any, source: Record<string, any>): Promise<FrameArchive> {
  const archive = canonicalizeFrameArchive(source);
  await insertRows(database, problems, [archive.problem]);
  await insertRows(database, agents, archive.agents);
  await insertRows(database, works, archive.works);
  await insertRows(database, claims, archive.claims);
  await insertRows(database, claimRelationships, archive.claimRelationships);
  await insertRows(database, facts, archive.facts);
  await insertRows(database, clauses, archive.clauses);
  await insertRows(database, constructions, archive.constructions);
  await insertRows(database, obstructions, archive.obstructions);
  await insertRows(database, reductions, archive.reductions);
  await insertRows(database, formalModels, archive.formalModels);
  await insertRows(database, frameSessions, archive.frameSessions);
  await insertRows(database, proposedTrials, archive.proposedTrials);
  await insertRows(database, statusCorrections, archive.statusCorrections);
  await insertRows(database, trials, archive.trials);
  await insertRows(database, gateRecords, archive.gateRecords);
  await insertRows(database, structuralScans, archive.structuralScans);
  await insertRows(database, watchConditions, archive.watchConditions);
  await insertRows(database, observations, archive.observations);
  await insertRows(database, evidence, archive.evidence);
  await insertRows(database, clauseStatusUpdates, archive.clauseStatusUpdates);
  return rowArchive(archive);
}

function rowArchive(archive: FrameArchive): FrameArchive {
  return {
    ...archive,
    problem: row(archive.problem),
    agents: sorted(archive.agents),
    works: sorted(archive.works),
    claims: sorted(archive.claims),
    claimRelationships: sorted(archive.claimRelationships),
    evidence: sorted(archive.evidence),
    facts: sorted(archive.facts),
    clauses: sorted(archive.clauses),
    clauseStatusUpdates: sorted(archive.clauseStatusUpdates),
    constructions: sorted(archive.constructions),
    obstructions: sorted(archive.obstructions),
    reductions: sorted(archive.reductions),
    formalModels: sorted(archive.formalModels),
    frameSessions: sorted(archive.frameSessions),
    proposedTrials: sorted(archive.proposedTrials),
    statusCorrections: sorted(archive.statusCorrections),
    trials: sorted(archive.trials),
    gateRecords: sorted(archive.gateRecords),
    structuralScans: sorted(archive.structuralScans),
    watchConditions: sorted(archive.watchConditions),
    observations: sorted(archive.observations),
  };
}

async function scopedRows(database: any, table: any, problemId: string): Promise<Record<string, unknown>[]> {
  const t = ANY(table);
  return ANY(database.select().from(table)).where(eq(t.problemId, problemId)).orderBy(asc(t.id));
}

export async function exportFrameArchive(database: any, problemId: string): Promise<FrameArchive> {
  const problemRows = await ANY(database.select().from(problems)).where(eq(problems.id, problemId)).limit(1);
  if (!problemRows.length) throw Errors.notFound({ resource: "Problem", id: problemId });
  const problem = row(problemRows[0]);
  const archiveMeta = ((problem.context as Record<string, any>)?.frameArchive ?? {}) as Record<string, any>;
  const workIds = Array.isArray(archiveMeta.workIds) ? archiveMeta.workIds : [];
  const workRows = workIds.length
    ? await ANY(database.select().from(works)).where(inArray(works.id, workIds)).orderBy(asc(works.id))
    : [];
  const agentIds = Array.isArray(archiveMeta.agentIds) ? archiveMeta.agentIds : [];
  const agentRows = agentIds.length
    ? await ANY(database.select().from(agents)).where(inArray(agents.id, agentIds)).orderBy(asc(agents.id))
    : [];
  const frameSessionRows = await scopedRows(database, frameSessions, problemId);
  const clauseRows = await scopedRows(database, clauses, problemId);
  const clauseIds = clauseRows.map((clause) => String(clause.id));
  const clauseUpdateRows = clauseIds.length
    ? await ANY(database.select().from(clauseStatusUpdates))
        .where(inArray(clauseStatusUpdates.clauseId, clauseIds))
        .orderBy(asc(clauseStatusUpdates.id))
    : [];

  return rowArchive({
    problem,
    agents: sorted(agentRows),
    works: sorted(workRows),
    claims: sorted(await scopedRows(database, claims, problemId)),
    claimRelationships: sorted(await scopedRows(database, claimRelationships, problemId)),
    evidence: sorted(await scopedRows(database, evidence, problemId)),
    facts: sorted(await scopedRows(database, facts, problemId)),
    clauses: sorted(clauseRows),
    clauseStatusUpdates: sorted(clauseUpdateRows),
    constructions: sorted(await scopedRows(database, constructions, problemId)),
    obstructions: sorted(await scopedRows(database, obstructions, problemId)),
    reductions: sorted(await scopedRows(database, reductions, problemId)),
    formalModels: sorted(await scopedRows(database, formalModels, problemId)),
    frameSessions: sorted(frameSessionRows),
    proposedTrials: sorted(await scopedRows(database, proposedTrials, problemId)),
    statusCorrections: sorted(await scopedRows(database, statusCorrections, problemId)),
    trials: sorted(await scopedRows(database, trials, problemId)),
    gateRecords: sorted(await scopedRows(database, gateRecords, problemId)),
    structuralScans: sorted(await scopedRows(database, structuralScans, problemId)),
    watchConditions: sorted(await scopedRows(database, watchConditions, problemId)),
    observations: sorted(await scopedRows(database, observations, problemId)),
    archiveExtras: archiveMeta,
  });
}
