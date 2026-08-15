// Advisory work leases — ADR-0023 (S7).
//
// The problem: `resumptions` records sequential handoff ("here is where I
// stopped"). Nothing says "I am working on this RIGHT NOW", so two agents can
// each spend an hour on the same SAT search — the duplicate effort this system
// exists to eliminate.
//
// The rule that shapes everything below: **a lease is a coordination signal,
// never an authorization boundary.** No write path consults a lease. If one did,
// a dead agent's forgotten lease would strand the ledger until a human
// intervened, and "advisory" would decay into "permission" one reasonable-looking
// step at a time. What a lease refuses is the duplicate CLAIM OF WORK, never the
// work itself.
//
// Expiry is evaluated on read, so there is no reaper to fail and no lease that
// outlives the process holding it.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";

import { currentDb } from "../../generated/db.js";
import { claims, directions, frameSessions, leases, problems } from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod } from "../errors/validation.js";
import { ANY, READ_ROLES, WRITE_ROLES, registerPolicies, routePreamble, serializeRow } from "../route-helpers.js";
import { millis, toDate } from "../../domain/time.js";

/** Default and ceiling. A lease long enough to be forgotten is a lock. */
const DEFAULT_TTL_SECONDS = 900; // 15 minutes
const MAX_TTL_SECONDS = 21_600; // 6 hours

const acquireSchema = z
  .object({
    problemId: z.string().min(1),
    subjectType: z.enum(["claim", "direction"]),
    subjectId: z.string().min(1),
    frameSessionId: z.string().min(1),
    ttlSeconds: z.number().int().min(1).max(MAX_TTL_SECONDS).optional(),
    note: z.string().min(1).optional(),
  })
  .strict();

const renewSchema = z
  .object({
    frameSessionId: z.string().min(1),
    ttlSeconds: z.number().int().min(1).max(MAX_TTL_SECONDS).optional(),
  })
  .strict();

const releaseSchema = z.object({ frameSessionId: z.string().min(1) }).strict();

const isLive = (row: Record<string, unknown>, now: Date): boolean =>
  row.releasedAt == null && millis(row.expiresAt) > now.getTime();

/** The subject must exist, and must belong to the problem it is leased under. */
async function assertSubject(db: any, subjectType: string, subjectId: string, problemId: string): Promise<void> {
  const table = subjectType === "claim" ? claims : directions;
  const rows = await ANY(db.select().from(table)).where(eq(ANY(table).id, subjectId)).limit(1);
  if (!rows.length) {
    throw Errors.notFound({ resource: subjectType === "claim" ? "Claim" : "Direction", id: subjectId, path: "/subjectId" });
  }
  if (String((rows[0] as Record<string, unknown>).problemId) !== problemId) {
    throw Errors.validationFailed("subjectId must belong to the named problem", [
      { path: "/subjectId", value: subjectId, rule: "lease-subject-problem-mismatch" },
    ]);
  }
}

async function acquireLease(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "AcquireLease");
  const parsed = acquireSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const { problemId, subjectType, subjectId, frameSessionId, ttlSeconds, note } = parsed.data;

  return withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const now = new Date();

    const problemRows = await db.select().from(problems).where(eq(problems.id, problemId)).limit(1);
    if (!problemRows.length) throw Errors.notFound({ resource: "Problem", id: problemId, path: "/problemId" });
    enforceTenant(String(problemRows[0].tenantId), req.tenant as NonNullable<typeof req.tenant>);

    const sessionRows = await db.select().from(frameSessions).where(eq(frameSessions.id, frameSessionId)).limit(1);
    if (!sessionRows.length) {
      throw Errors.notFound({ resource: "FrameSession", id: frameSessionId, path: "/frameSessionId" });
    }
    await assertSubject(db, subjectType, subjectId, problemId);

    // Serialize contenders on the subject row itself. Absent a row the unique
    // index is the backstop, so two simultaneous first-acquirers cannot both win.
    const existing = await db
      .select()
      .from(leases)
      .where(and(eq(leases.subjectType, subjectType as never), eq(leases.subjectId, subjectId)))
      .limit(1)
      .for("update");

    const expiresAt = new Date(now.getTime() + (ttlSeconds ?? DEFAULT_TTL_SECONDS) * 1000);

    if (existing.length) {
      const row = existing[0] as Record<string, unknown>;
      const heldByAnother = isLive(row, now) && String(row.frameSessionId) !== frameSessionId;
      if (heldByAnother) {
        throw Errors.leaseHeld({
          subjectType,
          subjectId,
          frameSessionId: String(row.frameSessionId),
          expiresAt: toDate(row.expiresAt),
        });
      }
      // Free, expired, or mine — take it (or extend it). One row per subject
      // means a holder re-acquiring gets the same lease id back, not a duplicate.
      const updated = await db
        .update(leases)
        .set({
          frameSessionId,
          problemId,
          acquiredAt: isLive(row, now) ? row.acquiredAt : now,
          expiresAt,
          releasedAt: null,
          ...(note !== undefined ? { note } : {}),
          updatedAt: now,
          version: sql`${leases.version} + 1`,
        })
        .where(eq(leases.id, String(row.id)))
        .returning();
      const payload = serializeRow(updated[0] as Record<string, unknown>);
      await enqueueEvent("LeaseAcquired", payload, req.tenant!.tenantId);
      reply.code(201);
      return payload;
    }

    const inserted = await db
      .insert(leases)
      .values({
        id: randomUUID(),
        tenantId: req.tenant!.tenantId,
        problemId,
        subjectType: subjectType as never,
        subjectId,
        frameSessionId,
        acquiredAt: now,
        expiresAt,
        note: note ?? null,
        createdAt: now,
        updatedAt: now,
        version: 1,
      })
      .returning();
    const payload = serializeRow(inserted[0] as Record<string, unknown>);
    await enqueueEvent("LeaseAcquired", payload, req.tenant!.tenantId);
    reply.code(201);
    return payload;
  });
}

/** Load a lease for mutation and prove the caller holds it. */
async function heldLease(db: any, id: string, frameSessionId: string, req: FastifyRequest, now: Date) {
  const rows = await db.select().from(leases).where(eq(leases.id, id)).limit(1).for("update");
  if (!rows.length) throw Errors.notFound({ resource: "Lease", id });
  const row = rows[0] as Record<string, unknown>;
  enforceTenant(String(row.tenantId), req.tenant as NonNullable<typeof req.tenant>);
  if (String(row.frameSessionId) !== frameSessionId) {
    throw Errors.leaseHeld({
      subjectType: String(row.subjectType),
      subjectId: String(row.subjectId),
      frameSessionId: String(row.frameSessionId),
      expiresAt: toDate(row.expiresAt),
    });
  }
  if (!isLive(row, now)) {
    // Renewing something you no longer hold is a lie about the past. Re-acquire.
    throw Errors.validationFailed(
      "this lease has expired or been released — acquire it again rather than renewing a lease you no longer hold",
      [{ path: "/id", value: id, rule: "lease-not-live" }],
    );
  }
  return row;
}

async function renewLease(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "RenewLease");
  const parsed = renewSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  return withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const now = new Date();
    const id = (req.params as { id: string }).id;
    const row = await heldLease(db, id, parsed.data.frameSessionId, req, now);

    const updated = await db
      .update(leases)
      .set({
        expiresAt: new Date(now.getTime() + (parsed.data.ttlSeconds ?? DEFAULT_TTL_SECONDS) * 1000),
        updatedAt: now,
        version: sql`${leases.version} + 1`,
      })
      .where(eq(leases.id, String(row.id)))
      .returning();
    reply.code(200);
    return serializeRow(updated[0] as Record<string, unknown>);
  });
}

async function releaseLease(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "ReleaseLease");
  const parsed = releaseSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  return withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const now = new Date();
    const id = (req.params as { id: string }).id;
    const row = await heldLease(db, id, parsed.data.frameSessionId, req, now);

    const updated = await db
      .update(leases)
      .set({ releasedAt: now, expiresAt: now, updatedAt: now, version: sql`${leases.version} + 1` })
      .where(eq(leases.id, String(row.id)))
      .returning();
    const payload = serializeRow(updated[0] as Record<string, unknown>);
    await enqueueEvent("LeaseReleased", payload, req.tenant!.tenantId);
    reply.code(200);
    return payload;
  });
}

async function listLeases(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "ListProblemLeases");
  const problemId = (req.params as { id: string }).id;

  return withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const now = new Date();
    const problemRows = await db.select().from(problems).where(eq(problems.id, problemId)).limit(1);
    if (!problemRows.length) throw Errors.notFound({ resource: "Problem", id: problemId });
    enforceTenant(String(problemRows[0].tenantId), req.tenant as NonNullable<typeof req.tenant>);

    // Live only. A list that included expired rows would report work nobody is
    // doing, which is worse than no list at all.
    const rows = await db
      .select()
      .from(leases)
      .where(and(eq(leases.problemId, problemId), gt(leases.expiresAt, now)));
    const live = (rows as Array<Record<string, unknown>>).filter((row) => isLive(row, now));
    reply.code(200);
    return { problemId, leases: live.map((row) => serializeRow(row)), asOf: now.toISOString() };
  });
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;

  components["Lease"] = {
    type: "object",
    required: ["id", "problemId", "subjectType", "subjectId", "frameSessionId", "acquiredAt", "expiresAt"],
    properties: {
      id: { type: "string" },
      problemId: { type: "string" },
      subjectType: { type: "string", enum: ["claim", "direction"] },
      subjectId: { type: "string" },
      frameSessionId: { type: "string", description: "The holding SESSION — a lease belongs to the work, not the agent." },
      acquiredAt: { type: "string", format: "date-time" },
      expiresAt: { type: "string", format: "date-time" },
      releasedAt: { type: ["string", "null"], format: "date-time" },
      note: { type: ["string", "null"] },
      version: { type: "integer", minimum: 1 },
    },
    description:
      "An ADVISORY work lease. It announces that a session is working on a subject so two agents do "
      + "not duplicate an expensive search. It is NOT an authorization boundary: no write path consults "
      + "it, and an expired or forgotten lease can never block a write.",
  };

  paths["/leases"] = {
    post: {
      operationId: "AcquireLease",
      summary: "Acquire (or extend) an advisory work lease",
      description:
        "Announce that a session is working on a claim or direction. ADVISORY ONLY — this refuses a "
        + "duplicate claim of WORK, never the work itself; the subject stays writable by anyone. "
        + "Re-acquiring your own lease is idempotent and returns the same lease id. A subject whose "
        + "lease has EXPIRED is freely reclaimable, with no operator action: expiry is evaluated on "
        + "read, so a dead holder cannot strand a subject. Default TTL 900s, maximum 21600s.",
      tags: ["FrameSession"],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["problemId", "subjectType", "subjectId", "frameSessionId"],
              properties: {
                problemId: { type: "string" },
                subjectType: { type: "string", enum: ["claim", "direction"] },
                subjectId: { type: "string" },
                frameSessionId: { type: "string" },
                ttlSeconds: { type: "integer", minimum: 1, maximum: MAX_TTL_SECONDS, default: DEFAULT_TTL_SECONDS },
                note: { type: "string", description: "What you are doing, for the next agent that asks." },
              },
            },
          },
        },
      },
      responses: {
        "201": { description: "Lease held", content: { "application/json": { schema: { $ref: "#/components/schemas/Lease" } } } },
        "404": { description: "Unknown problem, session, or subject" },
        "409": {
          description: "lease_held (ER:LSE) — another session holds it; the envelope names the holder and carries retryAfter",
          content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } },
        },
        "422": { description: "validation_failed" },
      },
    },
  };
  paths["/leases/{id}/renew"] = {
    post: {
      operationId: "RenewLease",
      summary: "Extend a lease you hold",
      description: "Only the holding session may renew, and only while the lease is still live — renewing an expired lease would assert a hold you do not have. Re-acquire instead.",
      tags: ["FrameSession"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["frameSessionId"],
              properties: {
                frameSessionId: { type: "string" },
                ttlSeconds: { type: "integer", minimum: 1, maximum: MAX_TTL_SECONDS },
              },
            },
          },
        },
      },
      responses: {
        "200": { description: "Renewed", content: { "application/json": { schema: { $ref: "#/components/schemas/Lease" } } } },
        "404": { description: "Unknown lease" },
        "409": { description: "lease_held — you are not the holder" },
        "422": { description: "validation_failed (including an expired lease)" },
      },
    },
  };
  paths["/leases/{id}/release"] = {
    post: {
      operationId: "ReleaseLease",
      summary: "Release a lease you hold",
      description: "Frees the subject immediately rather than waiting for expiry. Releasing early is good manners, not a requirement — expiry is the guarantee.",
      tags: ["FrameSession"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: { type: "object", required: ["frameSessionId"], properties: { frameSessionId: { type: "string" } } },
          },
        },
      },
      responses: {
        "200": { description: "Released", content: { "application/json": { schema: { $ref: "#/components/schemas/Lease" } } } },
        "404": { description: "Unknown lease" },
        "409": { description: "lease_held — you are not the holder" },
      },
    },
  };
  paths["/problems/{id}/leases"] = {
    get: {
      operationId: "ListProblemLeases",
      summary: "Who is working on what, right now",
      description: "LIVE leases only — an expired lease reports work nobody is doing, which is worse than no list.",
      tags: ["FrameSession"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "Live leases",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["problemId", "leases", "asOf"],
                properties: {
                  problemId: { type: "string" },
                  asOf: { type: "string", format: "date-time" },
                  leases: { type: "array", items: { $ref: "#/components/schemas/Lease" } },
                },
              },
            },
          },
        },
        "404": { description: "Unknown problem" },
      },
    },
  };
}

export function registerLeaseRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("AcquireLease", WRITE_ROLES);
  registerPolicies("RenewLease", WRITE_ROLES);
  registerPolicies("ReleaseLease", WRITE_ROLES);
  registerPolicies("ListProblemLeases", READ_ROLES);
  app.post("/leases", acquireLease);
  app.post("/leases/:id/renew", renewLease);
  app.post("/leases/:id/release", releaseLease);
  app.get("/problems/:id/leases", listLeases);
  injectOpenApi();
}
