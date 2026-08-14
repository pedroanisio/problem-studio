// Ephemeral demo sessions (ADR-0019) — the assisted-demo control plane.
//
// A guided demo is only honest if the visitor can WRITE: this product's claim
// is that the server REFUSES illegal moves and says exactly why, and a
// read-only tour can only assert that, never show it. So each visitor gets a
// real, isolated, expiring tenant cloned from a template workspace: they can
// break it, and the next visitor starts clean.
//
// The surface is anonymous by necessity (a kiosk visitor holds no credential)
// and therefore gated hard, in this order:
//   DEMO_MODE=on  →  a template must be configured  →  concurrency cap  →
//   IP rate limit  →  a key that EXPIRES.
// Absent DEMO_MODE the route answers 404: a normal deployment cannot be
// talked into minting tenants for strangers.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, eq, getTableName, gt, isNull, like, or } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import { currentDb, withCurrentTransaction } from "../../generated/db.js";
import { apiKeys, problems, tenants } from "../../generated/db/schema.js";
import { generateApiKey } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { openapi } from "../../generated/openapi.js";
import { cloneOrder, referenceColumns, remapRow, selfReferencingColumns } from "../../domain/tenant-clone.js";
import { ENTITIES } from "../crud/entities.js";
import { Errors } from "../errors/factories.js";
import { deleteTenantScopedRows, tenantScopedTables } from "../tenancy/routes.js";
import { authenticate } from "../../generated/middleware/auth.js";

const ANY = (value: unknown): any => value as any;
const DEMO_TENANT_PREFIX = "demo-";

/**
 * Tenant-scoped but NOT workspace content — never cloned into a demo session:
 *   • events_outbox — a tenant's event HISTORY; copying it re-emits another
 *     tenant's past as if it had just happened here.
 *   • tenant_model_configs — external endpoints and the env var NAMES of their
 *     secrets; a demo visitor must not inherit the template's integrations.
 *   • tenant_recovery_policies — control-plane DR targets, not research work.
 *   • users — identity, not workspace; email is globally unique so a copy
 *     cannot exist alongside the original.
 * Everything else with a tenant_id IS the workspace and travels.
 */
const CLONE_EXCLUDED_TABLES = new Set([
  "events_outbox",
  "tenant_model_configs",
  "tenant_recovery_policies",
  // IDENTITY is not workspace content. `users` carries tenant_id (it names the
  // personal tenant, ADR-0018) but cloning an account is both meaningless and
  // impossible — email is globally unique, so the copy collides with the
  // original. Found live: the first real template had a registered owner.
  "users",
]);

function demoEnabled(): boolean {
  return (process.env.DEMO_MODE ?? "").toLowerCase() === "on";
}
function templateTenant(): string | null {
  const value = (process.env.DEMO_TEMPLATE_TENANT ?? "").trim();
  return value === "" ? null : value;
}
function ttlMinutes(): number {
  const raw = Number(process.env.DEMO_SESSION_TTL_MINUTES ?? "120");
  return Number.isFinite(raw) ? raw : 120;
}
function maxActiveSessions(): number {
  const raw = Number(process.env.DEMO_MAX_ACTIVE_SESSIONS ?? "25");
  return Number.isFinite(raw) && raw > 0 ? raw : 25;
}

/**
 * Array-valued reference columns, which carry no database FK (Postgres cannot
 * constrain array elements) but ARE graph edges — the entity registry is their
 * only declaration, so the clone reads it rather than guessing.
 */
function arrayReferenceColumnsByTable(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const entity of ENTITIES) {
    const arrays = (entity.references ?? [])
      .filter((reference) => reference.cardinality === "array")
      .map((reference) => reference.field);
    if (arrays.length > 0) out.set(getTableName(entity.table), arrays);
  }
  return out;
}

export interface CloneSummary {
  rows: number;
  problemId: string | null;
}

/**
 * Copy every tenant-scoped row from `fromTenantId` into `toTenantId` with new
 * identities. Three passes: (A) assign new ids for the whole graph so a
 * reference in ANY direction resolves, (B) insert parent-first with references
 * remapped and self-edges nulled, (C) restore the self-edges.
 */
export async function cloneTenantWorkspace(
  fromTenantId: string,
  toTenantId: string,
): Promise<CloneSummary> {
  const tables = tenantScopedTables().filter((table) => !CLONE_EXCLUDED_TABLES.has(getTableName(table)));
  const byName = new Map<string, PgTable>(tables.map((table) => [getTableName(table), table]));
  const arrayReferences = arrayReferenceColumnsByTable();
  const database = currentDb();

  // ── Pass A: read the whole source graph, mint the identity map ────────────
  const sourceRows = new Map<string, Record<string, unknown>[]>();
  const idMap = new Map<string, string>();
  for (const [name, table] of byName) {
    const rows = (await ANY(database.select().from(table)).where(
      eq(ANY(table).tenantId, fromTenantId),
    )) as Record<string, unknown>[];
    if (rows.length === 0) continue;
    sourceRows.set(name, rows);
    for (const row of rows) {
      if (typeof row.id === "string") idMap.set(row.id, randomUUID());
    }
  }

  // ── Pass B: insert parent-first ───────────────────────────────────────────
  let inserted = 0;
  const selfRefWork: Array<{ table: PgTable; columns: string[]; rows: Record<string, unknown>[] }> = [];
  for (const name of cloneOrder([...sourceRows.keys()].map((n) => byName.get(n)!))) {
    const table = byName.get(name)!;
    const rows = sourceRows.get(name) ?? [];
    if (rows.length === 0) continue;
    const selfReferences = selfReferencingColumns(table);
    const references = [...new Set([...referenceColumns(table), ...(arrayReferences.get(name) ?? [])])];
    const copies = rows.map((row) => ({
      ...remapRow(row, idMap, { referenceColumns: references, selfReferenceColumns: selfReferences }),
      tenantId: toTenantId,
    }));
    await ANY(database.insert(table)).values(copies);
    inserted += copies.length;
    if (selfReferences.length > 0) selfRefWork.push({ table, columns: selfReferences, rows });
  }

  // ── Pass C: restore self-edges now that every row exists ──────────────────
  for (const { table, columns, rows } of selfRefWork) {
    for (const row of rows) {
      const patch: Record<string, unknown> = {};
      for (const column of columns) {
        const value = row[column];
        if (typeof value === "string" && idMap.has(value)) patch[column] = idMap.get(value);
      }
      const newId = typeof row.id === "string" ? idMap.get(row.id) : undefined;
      if (newId && Object.keys(patch).length > 0) {
        await ANY(database.update(table)).set(patch).where(eq(ANY(table).id, newId));
      }
    }
  }

  const clonedProblems = (await ANY(database.select().from(problems)).where(
    eq(problems.tenantId, toTenantId),
  )) as Record<string, unknown>[];
  return { rows: inserted, problemId: clonedProblems.length > 0 ? String(clonedProblems[0].id) : null };
}

/** Demo tenants holding at least one live (unrevoked, unexpired) key. */
async function activeDemoTenantIds(): Promise<string[]> {
  const rows = (await ANY(currentDb().select({ tenantId: apiKeys.tenantId }).from(apiKeys)).where(
    and(
      like(apiKeys.tenantId, `${DEMO_TENANT_PREFIX}%`),
      isNull(apiKeys.revokedAt),
      or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, new Date())),
    ),
  )) as Array<{ tenantId: string }>;
  return [...new Set(rows.map((row) => row.tenantId))];
}

async function createSession(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  if (!demoEnabled()) throw Errors.notFound({ resource: "DemoSession", id: "demo" });
  rateLimit(req, reply);

  const template = templateTenant();
  if (!template) {
    throw Errors.validationFailed(
      "DEMO_TEMPLATE_TENANT is not configured — a demo session is a CLONE of a seeded workspace, never an empty tenant",
    );
  }
  const templateRows = await currentDb().select().from(tenants).where(eq(tenants.id, template)).limit(1);
  if (templateRows.length === 0) {
    throw Errors.validationFailed(`configured demo template tenant '${template}' does not exist`);
  }

  const active = await activeDemoTenantIds();
  if (active.length >= maxActiveSessions()) {
    throw Errors.rateLimited(
      `the demo is at capacity (${active.length} live sessions) — sessions expire on their own; retry shortly`,
      60,
    );
  }

  const tenantId = `${DEMO_TENANT_PREFIX}${randomUUID().slice(0, 8)}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMinutes() * 60_000);
  const minted = generateApiKey();

  const summary = await withCurrentTransaction(async () => {
    await currentDb()
      .insert(tenants)
      .values({ id: tenantId, name: `Demo session ${tenantId}`, plan: "demo", createdAt: now, updatedAt: now });
    const cloned = await cloneTenantWorkspace(template, tenantId);
    await currentDb().insert(apiKeys).values({
      id: randomUUID(),
      tenantId,
      hash: minted.hash,
      prefix: minted.prefix,
      label: "demo session",
      expiresAt,
      createdAt: now,
    });
    await enqueueEvent(
      "DemoSessionStarted",
      { tenantId, template, rows: cloned.rows, expiresAt: expiresAt.toISOString() },
      tenantId,
      currentDb(),
    );
    return cloned;
  });

  reply.code(201);
  return {
    tenantId,
    apiKey: minted.raw,
    expiresAt: expiresAt.toISOString(),
    problemId: summary.problemId,
    rows: summary.rows,
    // Live-session count INCLUDING this one: a kiosk operator (and the cap
    // itself) needs to see how close the platform is to capacity.
    activeSessions: active.length + 1,
  };
}

async function purgeExpired(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  if (req.auth?.role !== "ops_admin") {
    throw Errors.forbidden("purging demo sessions requires platform operator authority");
  }

  const all = (await ANY(currentDb().select({ id: tenants.id }).from(tenants)).where(
    like(tenants.id, `${DEMO_TENANT_PREFIX}%`),
  )) as Array<{ id: string }>;
  const live = new Set(await activeDemoTenantIds());
  const purged: string[] = [];
  for (const { id } of all) {
    if (live.has(id)) continue;
    await deleteTenantScopedRows(currentDb(), id);
    await ANY(currentDb().delete(apiKeys)).where(eq(apiKeys.tenantId, id));
    await ANY(currentDb().delete(tenants)).where(eq(tenants.id, id));
    purged.push(id);
  }
  reply.code(200);
  return { purged, remaining: [...live] };
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;
  components["DemoSession"] = {
    type: "object",
    required: ["tenantId", "apiKey", "expiresAt", "rows", "activeSessions"],
    properties: {
      tenantId: { type: "string" },
      apiKey: { type: "string", description: "Tenant key for this session only; expires at expiresAt." },
      expiresAt: { type: "string", format: "date-time" },
      problemId: { type: ["string", "null"], description: "First cloned problem — where a tour should land." },
      rows: { type: "integer", description: "Rows cloned from the template workspace." },
      activeSessions: { type: "integer", description: "Live demo sessions after this one (capacity telemetry)." },
    },
  };
  paths["/demo/sessions"] = {
    post: {
      operationId: "CreateDemoSession",
      summary: "Mint an isolated, expiring, pre-seeded demo workspace (DEMO_MODE only)",
      description:
        "ADR-0019. Clones the configured template tenant into a fresh `demo-*` tenant and returns a " +
        "short-lived tenant key, so a kiosk visitor gets a REAL writable workspace: the guided tour can " +
        "make the FRAME laws fire (refusals, quarantine, sweep demotions) instead of narrating them. " +
        "Anonymous by necessity and gated accordingly: absent DEMO_MODE the route does not exist (404); " +
        "with no configured template it refuses (422); concurrent sessions are capped (429) and IP " +
        "rate-limited. The minted key expires and the session becomes inert.",
      tags: ["Demo"],
      security: [],
      responses: {
        "201": { description: "Session", content: { "application/json": { schema: { $ref: "#/components/schemas/DemoSession" } } } },
        "404": { description: "DEMO_MODE is off — the surface does not exist" },
        "422": { description: "No template configured" },
        "429": { description: "Demo at capacity" },
      },
    },
  };
  paths["/admin/demo/purge"] = {
    post: {
      operationId: "PurgeDemoSessions",
      summary: "Reclaim demo tenants whose sessions have expired (ops only)",
      tags: ["Demo"],
      security: [{ bearerAuth: [] }],
      responses: {
        "200": { description: "Purge report" },
        "403": { description: "Operator authority required" },
      },
    },
  };
}

export function registerDemoRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  app.post("/demo/sessions", createSession);
  app.post("/admin/demo/purge", purgeExpired);
  injectOpenApi();
}
