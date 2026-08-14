// src/application extension zone — DB load/persist for the paper read/write paths.
// Bridges the deterministic transforms (compose/ingest) to real persistence.

import { randomUUID } from "node:crypto";

import { eq, inArray, getTableColumns } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import {
  agents,
  citations,
  claims,
  evidence,
  findings,
  problems,
  quotations,
  works,
} from "../../generated/db/schema.js";
import { computeDedupKey } from "../../domain/dedup.js";
import { INGEST_AGENT_ID } from "./types.js";
import { Errors } from "../errors/factories.js";
import type { NewModelBundle } from "./types.js";

const ANY = (x: unknown) => x as any;

/** Load every row scoped to a problem into a NewModelBundle (works are pulled by
 *  reference, since `works` is a shared bibliographic table without a problemId).
 *  Returns null when the problem does not exist. */
export async function loadProblemBundle(problemId: string): Promise<NewModelBundle | null> {
  const [problem] = await ANY(currentDb().select().from(problems)).where(eq(problems.id, problemId)).limit(1);
  if (!problem) return null;

  const [cl, ev, ci, qu, fi] = await Promise.all([
    ANY(currentDb().select().from(claims)).where(eq(claims.problemId, problemId)),
    ANY(currentDb().select().from(evidence)).where(eq(evidence.problemId, problemId)),
    ANY(currentDb().select().from(citations)).where(eq(citations.problemId, problemId)),
    ANY(currentDb().select().from(quotations)).where(eq(quotations.problemId, problemId)),
    ANY(currentDb().select().from(findings)).where(eq(findings.problemId, problemId)),
  ]);

  const workIds = [
    ...ev.map((e: any) => e.workId),
    ...ci.map((c: any) => c.citedWorkId),
    ...qu.map((q: any) => q.workId),
  ].filter((x): x is string => typeof x === "string");
  const wk = workIds.length
    ? await ANY(currentDb().select().from(works)).where(inArray(works.id, [...new Set(workIds)]))
    : [];

  return {
    problem: { id: problem.id, title: problem.title, domain: problem.domain, target: problem.target, description: problem.description },
    claims: cl,
    works: wk,
    evidence: ev,
    citations: ci,
    quotations: qu,
    findings: fi,
  };
}

/** True if a row with this id already exists in the table. */
async function exists(table: unknown, id: string): Promise<boolean> {
  const rows = await ANY(currentDb().select().from(table as any)).where(eq(ANY(table).id, id)).limit(1);
  return rows.length > 0;
}

/** Insert `rows` into `table`, stamping id/createdAt/updatedAt/version where the
 *  table has them, dropping keys the table lacks, and skipping rows whose id
 *  already exists. Returns the number actually inserted. */
async function insertRows(
  table: unknown,
  rows: Record<string, unknown>[],
  now: Date,
  opts: { dedupText?: string; tenantId?: string | null } = {},
): Promise<number> {
  const cols = new Set(Object.keys(getTableColumns(table as any)));
  let inserted = 0;
  for (const data of rows) {
    const row: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) {
      if (cols.has(k) && v !== undefined) row[k] = v;
    }
    if (cols.has("id") && !row.id) row.id = randomUUID();
    if (cols.has("tenantId") && row.tenantId === undefined) row.tenantId = opts.tenantId ?? null;
    if (cols.has("createdAt") && row.createdAt === undefined) row.createdAt = now;
    if (cols.has("updatedAt") && row.updatedAt === undefined) row.updatedAt = now;
    if (cols.has("version") && row.version === undefined) row.version = 1;
    if (opts.dedupText && cols.has("canonicalForm") && typeof data[opts.dedupText] === "string") {
      const { canonicalForm, canonicalHashValue } = computeDedupKey(data[opts.dedupText] as string);
      row.canonicalForm = canonicalForm;
      row.canonicalHashValue = canonicalHashValue;
      row.deduplicationConfidence = "1.00";
      row.deduplicatedAt = now;
    }
    if (row.id && (await exists(table, row.id as string))) continue; // idempotent re-import
    await ANY(currentDb().insert(table as any)).values(row);
    inserted += 1;
  }
  return inserted;
}

export interface ImportCounts {
  claims: number;
  works: number;
  quotations: number;
  evidence: number;
  citations: number;
  findings: number;
}

/** Persist an ingested bundle into an EXISTING problem. Every problem-scoped row
 *  is re-homed onto `problemId` (the import target), references are preserved by
 *  keeping the ingested ids, and a synthetic ingest agent is ensured for the
 *  agentId FK. Idempotent: rows whose id already exists are skipped. */
export async function importBundle(problemId: string, bundle: NewModelBundle): Promise<ImportCounts> {
  const now = new Date();
  const [problem] = await ANY(currentDb().select({ tenantId: problems.tenantId }).from(problems)).where(eq(problems.id, problemId)).limit(1);
  if (!problem) throw Errors.notFound({ resource: "Problem", id: problemId });
  const tenantId = (problem as { tenantId?: string | null }).tenantId ?? null;

  if (!(await exists(agents, INGEST_AGENT_ID))) {
    await ANY(currentDb().insert(agents)).values({
      id: INGEST_AGENT_ID,
      tenantId,
      type: "ai_model",
      name: "Paper Ingest",
      firstSeen: now,
      lastSeen: now,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
  }

  const rehome = (rows: readonly unknown[] | undefined): Record<string, unknown>[] =>
    (rows ?? []).map((r) => ({ ...(r as Record<string, unknown>), problemId, tenantId }));

  return {
    // rehome stamps problemId; insertRows drops it for `works` (no such column).
    works: await insertRows(works, rehome(bundle.works), now, { tenantId }),
    claims: await insertRows(claims, rehome(bundle.claims), now, { dedupText: "statement", tenantId }),
    quotations: await insertRows(quotations, rehome(bundle.quotations), now, { tenantId }),
    evidence: await insertRows(evidence, rehome(bundle.evidence), now, { tenantId }),
    citations: await insertRows(citations, rehome(bundle.citations), now, { tenantId }),
    findings: await insertRows(findings, rehome(bundle.findings), now, { tenantId }),
  };
}
