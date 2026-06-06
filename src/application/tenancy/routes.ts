import { randomUUID } from "node:crypto";

import { and, eq, getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import {
  tenantBackupExpiryWindowDays,
  tenantBackupRpoMinutes,
  tenantBackupRtoMinutes,
  tenantRestoreDrillIntervalDays,
} from "../../generated/config.js";
import { currentDb, withCurrentTransaction } from "../../generated/db.js";
import * as schema from "../../generated/db/schema.js";
import {
  apiKeys,
  eventsOutbox,
  memberships,
  problems,
  tenantDeletionCertificates,
  tenantModelConfigs,
  tenants,
} from "../../generated/db/schema.js";
import { authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { deleteProblemGraphs, type GraphDeletionSummary } from "../../infrastructure/triplestore.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod } from "../errors/validation.js";

const ANY = (value: unknown) => value as any;
const DAY_MS = 24 * 60 * 60 * 1000;

const provisionTenantBody = z.object({
  id: z.string().min(1).max(120).regex(/^[a-zA-Z0-9_.:-]+$/).optional(),
  name: z.string().min(1).max(240),
  plan: z.string().min(1).max(80).default("free"),
  ownerUserId: z.string().min(1).max(240).optional(),
});

const ModelServiceParam = z.enum(["canonical_extractor", "owl_reasoner"]);
const tenantModelConfigBody = z.object({
  endpointUrl: z.string().url().max(2_000),
  apiKeyEnvVar: z.string().min(1).max(240).regex(/^[A-Za-z_][A-Za-z0-9_]*$/).optional(),
  authHeaderName: z.string().min(1).max(120).regex(/^[A-Za-z0-9-]+$/).default("authorization"),
  enabled: z.boolean().default(true),
}).strict();

function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

async function requireOpsAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  if (req.auth?.role !== "ops_admin") {
    throw Errors.forbidden("tenant lifecycle operations require platform operator authority");
  }
}

function idParam(req: FastifyRequest): string {
  const id = (req.params as { id?: unknown } | undefined)?.id;
  if (typeof id !== "string" || id.length === 0) {
    throw Errors.validationFailed("tenant id path parameter is required");
  }
  return id;
}

async function findTenant(id: string) {
  const rows = await currentDb().select().from(tenants).where(eq(tenants.id, id)).limit(1);
  return rows[0] ?? null;
}

function tenantScopedTables(): PgTable[] {
  const out: PgTable[] = [];
  const skipped = new Set(["tenants", "memberships", "api_keys"]);
  for (const value of Object.values(schema as Record<string, unknown>)) {
    if (!is(value, PgTable)) continue;
    const tableName = getTableName(value);
    if (skipped.has(tableName)) continue;
    const columns = getTableColumns(value);
    if ("tenantId" in columns) out.push(value);
  }
  return out;
}

async function deleteTenantScopedRows(database: ReturnType<typeof currentDb>, tenantId: string): Promise<void> {
  const pending = tenantScopedTables();
  let remaining = pending;
  for (let pass = 0; pass < pending.length && remaining.length > 0; pass++) {
    const next: PgTable[] = [];
    for (const table of remaining) {
      try {
        await ANY(database.delete(table)).where(eq(ANY(table).tenantId, tenantId));
      } catch (error) {
        if ((error as { code?: unknown })?.code === "23503") next.push(table);
        else throw error;
      }
    }
    if (next.length === remaining.length) break;
    remaining = next;
  }
}

async function cleanupInfraRows(database: ReturnType<typeof currentDb>, tenantId: string): Promise<void> {
  await database.delete(tenantModelConfigs).where(eq(tenantModelConfigs.tenantId, tenantId));
  await database.delete(apiKeys).where(eq(apiKeys.tenantId, tenantId));
  await database.delete(memberships).where(eq(memberships.tenantId, tenantId));
}

async function countRowsForTenant(
  database: ReturnType<typeof currentDb>,
  table: PgTable,
  tenantColumn: unknown,
  tenantId: string,
): Promise<number> {
  const rows = await ANY(database.select({ count: sql<string>`count(*)` }).from(table))
    .where(eq(ANY(tenantColumn), tenantId));
  return Number(rows[0]?.count ?? 0);
}

async function tenantResidualCounts(
  database: ReturnType<typeof currentDb>,
  tenantId: string,
): Promise<{ sqlResidualRows: number; sqlResidualRowsByTable: Record<string, number> }> {
  const sqlResidualRowsByTable: Record<string, number> = {};
  for (const table of tenantScopedTables()) {
    const count = await countRowsForTenant(database, table, ANY(table).tenantId, tenantId);
    if (count > 0) sqlResidualRowsByTable[getTableName(table)] = count;
  }

  const infraTables = [
    { name: "tenants", table: tenants, column: tenants.id },
    { name: "memberships", table: memberships, column: memberships.tenantId },
    { name: "api_keys", table: apiKeys, column: apiKeys.tenantId },
    { name: "tenant_model_configs", table: tenantModelConfigs, column: tenantModelConfigs.tenantId },
  ] as const;
  for (const { name, table, column } of infraTables) {
    const count = await countRowsForTenant(database, table, column, tenantId);
    if (count > 0) sqlResidualRowsByTable[name] = count;
  }

  return {
    sqlResidualRows: Object.values(sqlResidualRowsByTable).reduce((sum, count) => sum + count, 0),
    sqlResidualRowsByTable,
  };
}

async function tenantProblemIds(database: ReturnType<typeof currentDb>, tenantId: string): Promise<string[]> {
  const rows = await database
    .select({ id: problems.id })
    .from(problems)
    .where(eq(problems.tenantId, tenantId));
  return rows.map((row) => row.id);
}

function serializeDeletionCertificate(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    tenantId: row.deletedTenantId,
    tenantName: row.tenantName,
    requestedBy: row.requestedBy ?? null,
    status: row.status,
    deletedAt: row.deletedAt instanceof Date ? row.deletedAt.toISOString() : row.deletedAt,
    backupExpiresAt: row.backupExpiresAt instanceof Date ? row.backupExpiresAt.toISOString() : row.backupExpiresAt,
    backupExpiryWindowDays: row.backupExpiryWindowDays,
    verificationSummary: row.verificationSummary,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
  };
}

function recoveryPolicyForTenant(tenantId: string): Record<string, unknown> {
  return {
    tenantId,
    backup: {
      pitrRequired: true,
      backupExpiryWindowDays: tenantBackupExpiryWindowDays(),
      rpoMinutes: tenantBackupRpoMinutes(),
      rtoMinutes: tenantBackupRtoMinutes(),
      restoreDrillIntervalDays: tenantRestoreDrillIntervalDays(),
    },
  };
}

async function createDeletionCertificate(
  database: ReturnType<typeof currentDb>,
  req: FastifyRequest,
  tenant: Record<string, unknown>,
  graphDeletion: GraphDeletionSummary,
): Promise<Record<string, unknown>> {
  const deletedAt = new Date();
  const backupExpiryWindowDays = tenantBackupExpiryWindowDays();
  const backupExpiresAt = new Date(deletedAt.getTime() + backupExpiryWindowDays * DAY_MS);
  const deletedTenantId = String(tenant.id);
  const verificationSummary = {
    ...(await tenantResidualCounts(database, deletedTenantId)),
    graphDeletion,
  };
  const rows = await database
    .insert(tenantDeletionCertificates)
    .values({
      id: randomUUID(),
      deletedTenantId,
      tenantName: String(tenant.name),
      requestedBy: req.auth?.subject ?? req.auth?.id ?? null,
      status: "completed",
      deletedAt,
      backupExpiresAt,
      backupExpiryWindowDays,
      verificationSummary,
      createdAt: deletedAt,
    })
    .returning();
  return serializeDeletionCertificate(rows[0] as Record<string, unknown>);
}

async function provisionTenant(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const parsed = provisionTenantBody.safeParse(req.body);
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  const now = new Date();
  const id = parsed.data.id ?? randomUUID();
  const existing = await findTenant(id);
  if (existing) throw Errors.duplicateResource(`tenant '${id}' already exists`, id);

  return withCurrentTransaction(async (tx) => {
    const tenantRows = await tx.insert(tenants).values({
      id,
      name: parsed.data.name,
      plan: parsed.data.plan,
      status: "active",
      createdAt: now,
      updatedAt: now,
    }).returning();

    let ownerMembership: Record<string, unknown> | null = null;
    if (parsed.data.ownerUserId) {
      const membershipRows = await tx.insert(memberships).values({
        id: randomUUID(),
        tenantId: id,
        userId: parsed.data.ownerUserId,
        role: "admin",
        createdAt: now,
        updatedAt: now,
      }).returning();
      ownerMembership = serializeRow(membershipRows[0] as Record<string, unknown>);
    }

    reply.code(201);
    return {
      tenant: serializeRow(tenantRows[0] as Record<string, unknown>),
      ownerMembership,
    };
  });
}

async function suspendTenant(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound(`tenant '${id}' not found`);

  const rows = await currentDb()
    .update(tenants)
    .set({ status: "suspended", updatedAt: new Date() })
    .where(eq(tenants.id, id))
    .returning();
  return serializeRow(rows[0] as Record<string, unknown>);
}

async function offboardTenant(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound(`tenant '${id}' not found`);

  const problemIds = await tenantProblemIds(currentDb(), id);
  const graphDeletion = await deleteProblemGraphs(id, problemIds);

  const deletionCertificate = await withCurrentTransaction(async (tx) => {
    await tx.update(tenants).set({ status: "offboarding", updatedAt: new Date() }).where(eq(tenants.id, id));
    await deleteTenantScopedRows(tx, id);
    await cleanupInfraRows(tx, id);
    await tx.delete(tenants).where(eq(tenants.id, id));
    await deleteTenantScopedRows(tx, id);
    return createDeletionCertificate(tx, req, existing as Record<string, unknown>, graphDeletion);
  });

  return { id, status: "offboarded", deletionCertificate };
}

function increment(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

function usagePayload(row: { payload: unknown }): Record<string, unknown> {
  return row.payload && typeof row.payload === "object" ? row.payload as Record<string, unknown> : {};
}

function usageCostCents(payload: Record<string, unknown>): number {
  return typeof payload.estimatedCostCents === "number" && Number.isFinite(payload.estimatedCostCents) ? payload.estimatedCostCents : 0;
}

async function tenantUsage(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound(`tenant '${id}' not found`);

  const rows = await currentDb()
    .select({ payload: eventsOutbox.payload })
    .from(eventsOutbox)
    .where(and(eq(eventsOutbox.tenantId, id), eq(eventsOutbox.eventName, "ApiCallUsageRecorded")));
  const externalRows = await currentDb()
    .select({ payload: eventsOutbox.payload })
    .from(eventsOutbox)
    .where(and(eq(eventsOutbox.tenantId, id), eq(eventsOutbox.eventName, "ReasoningExternalUsageRecorded")));

  const byStatus: Record<string, number> = {};
  const byOperation = new Map<string, { operation: string; count: number; statuses: Record<string, number> }>();
  for (const row of rows) {
    const payload = usagePayload(row);
    const operation = typeof payload.operation === "string" && payload.operation.length > 0 ? payload.operation : "unknown";
    const status = String(payload.status ?? "unknown");
    increment(byStatus, status);
    const existingOperation = byOperation.get(operation) ?? { operation, count: 0, statuses: {} };
    existingOperation.count += 1;
    increment(existingOperation.statuses, status);
    byOperation.set(operation, existingOperation);
  }
  const externalByService = new Map<string, { service: string; count: number; estimatedCostCents: number; statuses: Record<string, number> }>();
  for (const row of externalRows) {
    const payload = usagePayload(row);
    const service = typeof payload.service === "string" && payload.service.length > 0 ? payload.service : "unknown";
    const status = String(payload.status ?? "unknown");
    const existingService = externalByService.get(service) ?? { service, count: 0, estimatedCostCents: 0, statuses: {} };
    existingService.count += 1;
    existingService.estimatedCostCents += usageCostCents(payload);
    increment(existingService.statuses, status);
    externalByService.set(service, existingService);
  }

  return {
    tenantId: id,
    totals: {
      apiCalls: rows.length,
      externalReasoningCalls: externalRows.length,
      externalReasoningCostCents: Array.from(externalByService.values()).reduce((sum, row) => sum + row.estimatedCostCents, 0),
    },
    byStatus,
    operations: Array.from(byOperation.values()).sort((a, b) => a.operation.localeCompare(b.operation)),
    externalReasoning: {
      byService: Array.from(externalByService.values()).sort((a, b) => a.service.localeCompare(b.service)),
    },
  };
}

async function tenantRecoveryPolicy(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound(`tenant '${id}' not found`);
  return recoveryPolicyForTenant(id);
}

function serviceParam(req: FastifyRequest): "canonical_extractor" | "owl_reasoner" {
  const service = (req.params as { service?: unknown } | undefined)?.service;
  const parsed = ModelServiceParam.safeParse(service);
  if (!parsed.success) {
    throw Errors.validationFailed("tenant model service must be canonical_extractor or owl_reasoner");
  }
  return parsed.data;
}

function serializeTenantModelConfig(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    tenantId: row.tenantId,
    service: row.service,
    endpointUrl: row.endpointUrl,
    authHeaderName: row.authHeaderName,
    apiKeyConfigured: typeof row.apiKeyEnvVar === "string" && row.apiKeyEnvVar.length > 0,
    enabled: row.enabled,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
  };
}

async function upsertTenantModelConfig(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound(`tenant '${id}' not found`);
  const service = serviceParam(req);
  const parsed = tenantModelConfigBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  return withCurrentTransaction(async (tx) => {
    const existingConfigs = await tx
      .select()
      .from(tenantModelConfigs)
      .where(and(eq(tenantModelConfigs.tenantId, id), eq(tenantModelConfigs.service, service)))
      .limit(1);

    const now = new Date();
    const mutableValues = {
      endpointUrl: parsed.data.endpointUrl,
      apiKeyEnvVar: parsed.data.apiKeyEnvVar ?? null,
      authHeaderName: parsed.data.authHeaderName,
      enabled: parsed.data.enabled,
      updatedAt: now,
    };
    const rows = existingConfigs[0]
      ? await tx
        .update(tenantModelConfigs)
        .set(mutableValues)
        .where(eq(tenantModelConfigs.id, existingConfigs[0].id))
        .returning()
      : await tx
        .insert(tenantModelConfigs)
        .values({
          id: randomUUID(),
          tenantId: id,
          service,
          ...mutableValues,
          createdAt: now,
        })
        .returning();

    return serializeTenantModelConfig(rows[0] as Record<string, unknown>);
  });
}

export function registerTenantAdminRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  app.post("/admin/tenants", provisionTenant);
  app.get("/admin/tenants/:id/usage", tenantUsage);
  app.get("/admin/tenants/:id/recovery-policy", tenantRecoveryPolicy);
  app.put("/admin/tenants/:id/model-configs/:service", upsertTenantModelConfig);
  app.post("/admin/tenants/:id/suspend", suspendTenant);
  app.post("/admin/tenants/:id/offboard", offboardTenant);
}

export const __tenantAdminInternals = {
  deleteTenantScopedRows,
  idParam,
  recoveryPolicyForTenant,
  serializeDeletionCertificate,
  serializeTenantModelConfig,
  tenantProblemIds,
};
