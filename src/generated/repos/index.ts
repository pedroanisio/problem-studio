// hand-extended: repository layer
//
// Persistence for the aggregates that have HTTP create/read bindings. The
// generated baseline shipped command handlers that never touched the database
// and query handlers that threw not_implemented; this module supplies the
// missing Drizzle-backed CRUD so the data layer is real and addressable.
//
// Timestamps are stored as `Date` (Postgres timestamptz) and returned as `Date`;
// handlers are responsible for ISO-string serialization at the HTTP boundary.

import { and, desc, eq } from "drizzle-orm";
import type { InferInsertModel, InferSelectModel } from "drizzle-orm";
import { currentDb } from "../db.js";
import { claims, facts, problems, questions, sessions, sources, studios } from "../db/schema.js";

/**
 * Serialize a persisted row for the HTTP boundary:
 *  - Postgres timestamptz columns come back as `Date`; the declared response
 *    schemas use ISO-8601 strings (`z.string().datetime({ offset: true })`), so
 *    convert them.
 *  - NULL columns (unset optional fields) are dropped rather than emitted as
 *    `null`; the entity schemas mark those fields `.optional()` (undefined), not
 *    nullable, so emitting `null` would fail the G11 response validation that
 *    the transition handlers run.
 */
export function serializeRow<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) continue;
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out as T;
}

export type ProblemRow = InferSelectModel<typeof problems>;
export type StudioRow = InferSelectModel<typeof studios>;
export type ClaimRow = InferSelectModel<typeof claims>;
export type QuestionRow = InferSelectModel<typeof questions>;
export type SessionRow = InferSelectModel<typeof sessions>;
export type FactRow = InferSelectModel<typeof facts>;
export type SourceRow = InferSelectModel<typeof sources>;

// NOTE: Problem/Claim/Fact create+get+update moved to the uniform CRUD layer
// (src/application/crud) in the frame_core reconciliation. Their former repo
// functions (insertProblem/getProblemById, insertClaim/getClaimById/updateClaim,
// insertFact/getFactById) were removed as dead code. The list-by-problem
// queries below are kept — they back the nested GET /problems/:id/{claims,facts}
// endpoints that remain on the repo layer.

// ---- Problem (reference lookup only; create/get live in the CRUD layer) ----

export async function getProblemById(id: string): Promise<ProblemRow | null> {
  const rows = await currentDb().select().from(problems).where(eq(problems.id, id)).limit(1);
  return rows[0] ?? null;
}

// ---- Studio ----------------------------------------------------------------

export async function insertStudio(row: InferInsertModel<typeof studios>): Promise<StudioRow> {
  await currentDb().insert(studios).values(row);
  return row as StudioRow;
}

export async function getStudioById(id: string): Promise<StudioRow | null> {
  const rows = await currentDb().select().from(studios).where(eq(studios.id, id)).limit(1);
  return rows[0] ?? null;
}

// ---- Session ---------------------------------------------------------------

export async function insertSession(row: InferInsertModel<typeof sessions>): Promise<SessionRow> {
  await currentDb().insert(sessions).values(row);
  return row as SessionRow;
}

export async function listStudiosByProblem(problemId: string, limit = 100): Promise<StudioRow[]> {
  return currentDb()
    .select()
    .from(studios)
    .where(eq(studios.problemId, problemId))
    .orderBy(desc(studios.createdAt))
    .limit(limit);
}

// ---- Claim (nested list only; create/get/update live in the CRUD layer) ----

export async function listClaimsByProblem(problemId: string, limit = 200): Promise<ClaimRow[]> {
  return currentDb()
    .select()
    .from(claims)
    .where(eq(claims.problemId, problemId))
    .orderBy(desc(claims.createdAt))
    .limit(limit);
}

// ---- Question --------------------------------------------------------------

export async function insertQuestion(row: InferInsertModel<typeof questions>): Promise<QuestionRow> {
  await currentDb().insert(questions).values(row);
  return row as QuestionRow;
}

export async function getQuestionById(id: string): Promise<QuestionRow | null> {
  const rows = await currentDb().select().from(questions).where(eq(questions.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Optimistic-concurrency update for Question; see {@link updateClaim}. */
export async function updateQuestion(
  id: string,
  expectVersion: number,
  patch: Partial<InferInsertModel<typeof questions>>,
): Promise<QuestionRow | null> {
  await currentDb().update(questions).set(patch).where(and(eq(questions.id, id), eq(questions.version, expectVersion)));
  const row = await getQuestionById(id);
  if (!row || row.version !== expectVersion + 1) return null;
  return row;
}

// ---- Fact (nested list only; create/get live in the CRUD layer) ------------

export async function listFactsByProblem(problemId: string, limit = 200): Promise<FactRow[]> {
  return currentDb().select().from(facts).where(eq(facts.problemId, problemId)).orderBy(desc(facts.createdAt)).limit(limit);
}

// ---- Source (spec extension) -----------------------------------------------

export async function insertSource(row: InferInsertModel<typeof sources>): Promise<SourceRow> {
  await currentDb().insert(sources).values(row);
  return row as SourceRow;
}

export async function getSourceById(id: string): Promise<SourceRow | null> {
  const rows = await currentDb().select().from(sources).where(eq(sources.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function listSourcesByProblem(problemId: string, limit = 200): Promise<SourceRow[]> {
  return currentDb().select().from(sources).where(eq(sources.problemId, problemId)).orderBy(desc(sources.createdAt)).limit(limit);
}
