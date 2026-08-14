import { randomUUID } from "node:crypto";

import { and, asc, desc, eq, getTableColumns, getTableName, gte, is, isNull, lte, sql } from "drizzle-orm";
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
  tenantRecoveryPolicies,
  tenants,
} from "../../generated/db/schema.js";
import { authenticate, generateApiKey } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { enqueueEvent } from "../../generated/outbox.js";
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
  issueOwnerApiKey: z.boolean().default(true),
});

const MEMBERSHIP_ROLES = ["admin", "researcher", "viewer"] as const;
const TENANT_STATUSES = ["active", "suspended", "offboarding"] as const;

const listTenantsQuery = z.object({
  status: z.enum(TENANT_STATUSES).optional(),
  plan: z.string().min(1).max(80).optional(),
  q: z.string().min(1).max(240).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const issueApiKeyBody = z
  .object({
    label: z.string().min(1).max(120).optional(),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

const rotateApiKeyBody = z
  .object({
    gracePeriodMinutes: z.coerce.number().int().min(0).max(1440).default(0),
    label: z.string().min(1).max(120).optional(),
    expiresAt: z.string().datetime().optional(),
  })
  .strict();

const addMembershipBody = z
  .object({
    userId: z.string().min(1).max(240),
    role: z.enum(MEMBERSHIP_ROLES),
  })
  .strict();

const patchMembershipBody = z.object({ role: z.enum(MEMBERSHIP_ROLES) }).strict();

const fleetUsageQuery = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  groupBy: z.enum(["tenant", "plan", "operation", "service"]).default("tenant"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const recoveryPolicyBody = z
  .object({
    rpoMinutes: z.coerce.number().int().positive().optional(),
    rtoMinutes: z.coerce.number().int().positive().optional(),
    backupExpiryWindowDays: z.coerce.number().int().positive().optional(),
    restoreDrillIntervalDays: z.coerce.number().int().positive().optional(),
    enforcement: z.literal("advisory").default("advisory"),
  })
  .strict();

export const ModelServiceParam = z.enum(["canonical_extractor", "owl_reasoner", "doc_ray", "scrapper"]);
export const tenantModelConfigBody = z.object({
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

function iso(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : null;
}

/** Serialize an api_keys row for the wire. NEVER emits `hash`; `key` (raw) only when minted. */
export function serializeApiKey(row: Record<string, unknown>, opts?: { raw?: string }): Record<string, unknown> {
  const expiresAt = iso(row.expiresAt);
  const expired = expiresAt != null && Date.parse(expiresAt) <= Date.now();
  const base = {
    id: row.id,
    tenantId: row.tenantId,
    label: (row.label as string | null) ?? null,
    prefix: row.prefix,
    createdAt: iso(row.createdAt),
    expiresAt,
    lastUsedAt: iso(row.lastUsedAt),
    revokedAt: iso(row.revokedAt),
    active: row.revokedAt == null && !expired,
  };
  return opts?.raw ? { ...base, key: opts.raw } : base;
}

function serializeMembership(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    role: row.role,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function membershipIdParam(req: FastifyRequest): string {
  const value = (req.params as { membershipId?: unknown } | undefined)?.membershipId;
  if (typeof value !== "string" || value.length === 0) {
    throw Errors.validationFailed("membership id path parameter is required");
  }
  return value;
}

function keyIdParam(req: FastifyRequest): string {
  const value = (req.params as { keyId?: unknown } | undefined)?.keyId;
  if (typeof value !== "string" || value.length === 0) {
    throw Errors.validationFailed("api key id path parameter is required");
  }
  return value;
}

async function countRows(table: PgTable, where: ReturnType<typeof eq> | undefined): Promise<number> {
  const q = ANY(currentDb().select({ c: sql<string>`count(*)` }).from(table));
  const rows = await (where ? q.where(where) : q);
  return Number(rows[0]?.c ?? 0);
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

export function tenantScopedTables(): PgTable[] {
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

export async function deleteTenantScopedRows(database: ReturnType<typeof currentDb>, tenantId: string): Promise<void> {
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

    // Onboarding fix: a provisioned tenant must be immediately usable. Mint an
    // initial API key and surface the raw secret exactly once.
    let apiKey: Record<string, unknown> | null = null;
    if (parsed.data.issueOwnerApiKey) {
      const minted = generateApiKey();
      const keyRows = await tx.insert(apiKeys).values({
        id: randomUUID(),
        tenantId: id,
        hash: minted.hash,
        prefix: minted.prefix,
        label: "owner",
        createdAt: now,
      }).returning();
      apiKey = serializeApiKey(keyRows[0] as Record<string, unknown>, { raw: minted.raw });
      await enqueueEvent("TenantApiKeyIssued", { tenantId: id, apiKeyId: keyRows[0]!.id, prefix: minted.prefix }, id, tx);
    }

    reply.code(201);
    return {
      tenant: serializeRow(tenantRows[0] as Record<string, unknown>),
      ownerMembership,
      ...(apiKey ? { apiKey } : {}),
    };
  });
}

async function suspendTenant(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound({ resource: "Tenant", id });
  if (existing.status === "offboarding") {
    throw Errors.invalidStateTransition(`tenant '${id}' is offboarding and cannot be suspended`, []);
  }

  const rows = await withCurrentTransaction(async (tx) => {
    const updated = await tx
      .update(tenants)
      .set({ status: "suspended", updatedAt: new Date() })
      .where(eq(tenants.id, id))
      .returning();
    await enqueueEvent("TenantSuspended", { tenantId: id }, id, tx);
    return updated;
  });
  return serializeRow(rows[0] as Record<string, unknown>);
}

async function reactivateTenant(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound({ resource: "Tenant", id });
  if (existing.status === "offboarding") {
    throw Errors.invalidStateTransition(`tenant '${id}' is offboarding and cannot be reactivated`, ["active", "suspended"]);
  }
  if (existing.status === "active") {
    return serializeRow(existing as Record<string, unknown>); // idempotent
  }

  const rows = await withCurrentTransaction(async (tx) => {
    const updated = await tx
      .update(tenants)
      .set({ status: "active", updatedAt: new Date() })
      .where(eq(tenants.id, id))
      .returning();
    await enqueueEvent("TenantReactivated", { tenantId: id }, id, tx);
    return updated;
  });
  return serializeRow(rows[0] as Record<string, unknown>);
}

async function offboardTenant(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound({ resource: "Tenant", id });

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
  if (!existing) throw Errors.notFound({ resource: "Tenant", id });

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

/** Effective policy = per-tenant override (if any) merged over platform defaults, with provenance. */
async function effectiveRecoveryPolicy(tenantId: string): Promise<Record<string, unknown>> {
  const overrides = await currentDb()
    .select()
    .from(tenantRecoveryPolicies)
    .where(eq(tenantRecoveryPolicies.tenantId, tenantId))
    .limit(1);
  const o = overrides[0];
  return {
    tenantId,
    backup: {
      pitrRequired: true,
      backupExpiryWindowDays: o?.backupExpiryWindowDays ?? tenantBackupExpiryWindowDays(),
      rpoMinutes: o?.rpoMinutes ?? tenantBackupRpoMinutes(),
      rtoMinutes: o?.rtoMinutes ?? tenantBackupRtoMinutes(),
      restoreDrillIntervalDays: o?.restoreDrillIntervalDays ?? tenantRestoreDrillIntervalDays(),
    },
    enforcement: o?.enforcement ?? "advisory",
    source: o ? "tenant_override" : "platform_default",
  };
}

async function tenantRecoveryPolicy(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound({ resource: "Tenant", id });
  return effectiveRecoveryPolicy(id);
}

async function putTenantRecoveryPolicy(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const existing = await findTenant(id);
  if (!existing) throw Errors.notFound({ resource: "Tenant", id });

  const raw = (req.body ?? {}) as Record<string, unknown>;
  // Recorded decision: per-tenant DR is advisory-only. "enforced" is a capability
  // the platform does not yet differentiate — refuse it explicitly (501) rather
  // than record an SLA it cannot honor.
  if (raw.enforcement === "enforced") {
    throw Errors.notImplemented(
      "per-tenant enforced DR is not available; recovery targets are recorded as advisory",
    );
  }
  const parsed = recoveryPolicyBody.safeParse(raw);
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  await withCurrentTransaction(async (tx) => {
    const now = new Date();
    const values = {
      rpoMinutes: parsed.data.rpoMinutes ?? null,
      rtoMinutes: parsed.data.rtoMinutes ?? null,
      backupExpiryWindowDays: parsed.data.backupExpiryWindowDays ?? null,
      restoreDrillIntervalDays: parsed.data.restoreDrillIntervalDays ?? null,
      enforcement: "advisory" as const,
      updatedBy: req.auth?.subject ?? req.auth?.id ?? null,
      updatedAt: now,
    };
    const current = await tx
      .select()
      .from(tenantRecoveryPolicies)
      .where(eq(tenantRecoveryPolicies.tenantId, id))
      .limit(1);
    if (current[0]) {
      await tx.update(tenantRecoveryPolicies).set(values).where(eq(tenantRecoveryPolicies.tenantId, id));
    } else {
      await tx.insert(tenantRecoveryPolicies).values({ tenantId: id, ...values });
    }
    await enqueueEvent("TenantRecoveryPolicyUpdated", { tenantId: id }, id, tx);
  });

  return effectiveRecoveryPolicy(id);
}

function serviceParam(req: FastifyRequest): "canonical_extractor" | "owl_reasoner" | "doc_ray" | "scrapper" {
  const raw = (req.params as { service?: string }).service ?? "";
  const parsed = ModelServiceParam.safeParse(raw);
  if (!parsed.success) {
    throw Errors.validationFailed("tenant model service must be canonical_extractor, owl_reasoner, doc_ray or scrapper");
  }
  return parsed.data;
}

export function serializeTenantModelConfig(row: Record<string, unknown>): Record<string, unknown> {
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
  if (!existing) throw Errors.notFound({ resource: "Tenant", id });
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

// ── A. Tenant read surface ────────────────────────────────────────────────

async function listTenants(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const parsed = listTenantsQuery.safeParse(req.query ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const { status, plan, q, limit, offset } = parsed.data;

  const conds = [];
  if (status) conds.push(eq(tenants.status, status));
  if (plan) conds.push(eq(tenants.plan, plan));
  if (q) conds.push(sql`lower(${tenants.name}) LIKE ${"%" + q.toLowerCase() + "%"}`);
  const where = conds.length ? and(...conds) : undefined;

  const rows = await currentDb()
    .select()
    .from(tenants)
    .where(where)
    .orderBy(desc(tenants.createdAt), asc(tenants.id))
    .limit(limit)
    .offset(offset);
  const total = await countRows(tenants, where);
  return { data: rows.map((r) => serializeRow(r as Record<string, unknown>)), pagination: { limit, offset, total } };
}

async function getTenant(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const [membershipCount, activeApiKeys, modelConfigs] = await Promise.all([
    countRows(memberships, eq(memberships.tenantId, id)),
    countRows(apiKeys, and(eq(apiKeys.tenantId, id), isNull(apiKeys.revokedAt))),
    countRows(tenantModelConfigs, eq(tenantModelConfigs.tenantId, id)),
  ]);
  return {
    tenant: serializeRow(tenant as Record<string, unknown>),
    summary: { memberships: membershipCount, activeApiKeys, modelConfigs },
  };
}

// ── C. API-key lifecycle ──────────────────────────────────────────────────

async function issueApiKey(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const parsed = issueApiKeyBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  const minted = generateApiKey();
  const now = new Date();
  const row = await withCurrentTransaction(async (tx) => {
    const rows = await tx
      .insert(apiKeys)
      .values({
        id: randomUUID(),
        tenantId: id,
        hash: minted.hash,
        prefix: minted.prefix,
        label: parsed.data.label ?? null,
        expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
        createdAt: now,
      })
      .returning();
    await enqueueEvent("TenantApiKeyIssued", { tenantId: id, apiKeyId: rows[0]!.id, prefix: minted.prefix }, id, tx);
    return rows[0];
  });
  reply.code(201);
  return serializeApiKey(row as Record<string, unknown>, { raw: minted.raw });
}

async function listApiKeys(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const parsed = paginationQuery.safeParse(req.query ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const { limit, offset } = parsed.data;
  const rows = await currentDb()
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.tenantId, id))
    .orderBy(desc(apiKeys.createdAt))
    .limit(limit)
    .offset(offset);
  const total = await countRows(apiKeys, eq(apiKeys.tenantId, id));
  return { data: rows.map((r) => serializeApiKey(r as Record<string, unknown>)), pagination: { limit, offset, total } };
}

async function rotateApiKey(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const keyId = keyIdParam(req);
  const parsed = rotateApiKeyBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  const existing = await currentDb()
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.tenantId, id)))
    .limit(1);
  const old = existing[0];
  if (!old) throw Errors.notFound({ resource: "ApiKey", id: keyId, path: "/keyId", within: { resource: "Tenant", id } });
  if (old.revokedAt) {
    throw Errors.invalidStateTransition(
      `api key '${keyId}' is already revoked; revocation is terminal — issue a new key instead`,
      [],
    );
  }

  const minted = generateApiKey();
  const now = new Date();
  const previousRevokesAt = new Date(now.getTime() + parsed.data.gracePeriodMinutes * 60_000);
  const created = await withCurrentTransaction(async (tx) => {
    const rows = await tx
      .insert(apiKeys)
      .values({
        id: randomUUID(),
        tenantId: id,
        hash: minted.hash,
        prefix: minted.prefix,
        label: parsed.data.label ?? old.label ?? null,
        expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
        createdAt: now,
      })
      .returning();
    await tx.update(apiKeys).set({ revokedAt: previousRevokesAt }).where(eq(apiKeys.id, keyId));
    await enqueueEvent("TenantApiKeyRotated", { tenantId: id, rotatedFrom: keyId, apiKeyId: rows[0]!.id }, id, tx);
    return rows[0];
  });
  reply.code(201);
  return {
    ...serializeApiKey(created as Record<string, unknown>, { raw: minted.raw }),
    rotatedFrom: keyId,
    previousRevokesAt: previousRevokesAt.toISOString(),
  };
}

async function revokeApiKey(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const keyId = keyIdParam(req);
  const rows = await currentDb()
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.tenantId, id)))
    .limit(1);
  const key = rows[0];
  if (!key) throw Errors.notFound({ resource: "ApiKey", id: keyId, path: "/keyId", within: { resource: "Tenant", id } });
  if (key.revokedAt) return { id: keyId, revokedAt: iso(key.revokedAt) }; // idempotent

  const now = new Date();
  await withCurrentTransaction(async (tx) => {
    await tx.update(apiKeys).set({ revokedAt: now }).where(eq(apiKeys.id, keyId));
    await enqueueEvent("TenantApiKeyRevoked", { tenantId: id, apiKeyId: keyId }, id, tx);
  });
  return { id: keyId, revokedAt: now.toISOString() };
}

// ── D. Membership management (federated identity — no users table) ─────────

async function listMemberships(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const parsed = paginationQuery.safeParse(req.query ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const { limit, offset } = parsed.data;
  const rows = await currentDb()
    .select()
    .from(memberships)
    .where(eq(memberships.tenantId, id))
    .orderBy(asc(memberships.createdAt))
    .limit(limit)
    .offset(offset);
  const total = await countRows(memberships, eq(memberships.tenantId, id));
  return { data: rows.map((r) => serializeMembership(r as Record<string, unknown>)), pagination: { limit, offset, total } };
}

async function addMembership(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const parsed = addMembershipBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  const dup = await currentDb()
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.tenantId, id), eq(memberships.userId, parsed.data.userId)))
    .limit(1);
  if (dup[0]) {
    throw Errors.duplicateResource(`user '${parsed.data.userId}' is already a member of tenant '${id}'`, dup[0].id);
  }

  const now = new Date();
  const row = await withCurrentTransaction(async (tx) => {
    const rows = await tx
      .insert(memberships)
      .values({ id: randomUUID(), tenantId: id, userId: parsed.data.userId, role: parsed.data.role, createdAt: now, updatedAt: now })
      .returning();
    await enqueueEvent(
      "TenantMembershipAdded",
      { tenantId: id, membershipId: rows[0]!.id, userId: parsed.data.userId, role: parsed.data.role },
      id,
      tx,
    );
    return rows[0];
  });
  reply.code(201);
  return serializeMembership(row as Record<string, unknown>);
}

async function patchMembership(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const membershipId = membershipIdParam(req);
  const parsed = patchMembershipBody.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  const rows = await currentDb()
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, id)))
    .limit(1);
  const current = rows[0];
  if (!current) throw Errors.notFound({ resource: "Membership", id: membershipId, path: "/membershipId", within: { resource: "Tenant", id } });
  if (current.role === "admin" && parsed.data.role !== "admin") {
    await assertNotLastAdmin(id, ["admin"]);
  }

  const now = new Date();
  const updated = await withCurrentTransaction(async (tx) => {
    const u = await tx
      .update(memberships)
      .set({ role: parsed.data.role, updatedAt: now })
      .where(eq(memberships.id, membershipId))
      .returning();
    await enqueueEvent("TenantMembershipRoleChanged", { tenantId: id, membershipId, role: parsed.data.role }, id, tx);
    return u[0];
  });
  return serializeMembership(updated as Record<string, unknown>);
}

async function removeMembership(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const id = idParam(req);
  const tenant = await findTenant(id);
  if (!tenant) throw Errors.notFound({ resource: "Tenant", id });
  const membershipId = membershipIdParam(req);
  const rows = await currentDb()
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, id)))
    .limit(1);
  const current = rows[0];
  if (!current) throw Errors.notFound({ resource: "Membership", id: membershipId, path: "/membershipId", within: { resource: "Tenant", id } });
  if (current.role === "admin") await assertNotLastAdmin(id, []);

  await withCurrentTransaction(async (tx) => {
    await tx.delete(memberships).where(eq(memberships.id, membershipId));
    await enqueueEvent("TenantMembershipRemoved", { tenantId: id, membershipId }, id, tx);
  });
  return { id: membershipId, removed: true };
}

async function assertNotLastAdmin(tenantId: string, allowed: string[]): Promise<void> {
  const admins = await countRows(memberships, and(eq(memberships.tenantId, tenantId), eq(memberships.role, "admin")));
  if (admins <= 1) {
    throw Errors.invalidStateTransition(
      `tenant '${tenantId}' must retain at least one admin membership`,
      allowed,
    );
  }
}

// ── E. Fleet usage (interim: reads the prunable outbox; honesty flags mandatory) ──

async function fleetUsage(req: FastifyRequest, reply: FastifyReply) {
  await requireOpsAdmin(req, reply);
  const parsed = fleetUsageQuery.safeParse(req.query ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const { groupBy, limit, offset } = parsed.data;
  const to = parsed.data.to ?? new Date().toISOString().slice(0, 10);
  const from = parsed.data.from ?? new Date(Date.now() - 30 * DAY_MS).toISOString().slice(0, 10);
  const window = and(
    gte(eventsOutbox.createdAt, new Date(`${from}T00:00:00.000Z`)),
    lte(eventsOutbox.createdAt, new Date(`${to}T23:59:59.999Z`)),
  );

  const apiRows = await currentDb()
    .select({ tenantId: eventsOutbox.tenantId, payload: eventsOutbox.payload })
    .from(eventsOutbox)
    .where(and(eq(eventsOutbox.eventName, "ApiCallUsageRecorded"), window));
  const extRows = await currentDb()
    .select({ tenantId: eventsOutbox.tenantId, payload: eventsOutbox.payload })
    .from(eventsOutbox)
    .where(and(eq(eventsOutbox.eventName, "ReasoningExternalUsageRecorded"), window));

  let planByTenant = new Map<string, string>();
  if (groupBy === "plan") {
    const trows = await currentDb().select({ id: tenants.id, plan: tenants.plan }).from(tenants);
    planByTenant = new Map(trows.map((t) => [t.id, t.plan]));
  }

  type Group = { key: string; apiCalls: number; externalReasoningCalls: number; costCents: number };
  const groups = new Map<string, Group>();
  const bucket = (k: string): Group => {
    let g = groups.get(k);
    if (!g) {
      g = { key: k, apiCalls: 0, externalReasoningCalls: 0, costCents: 0 };
      groups.set(k, g);
    }
    return g;
  };
  const keyFor = (tenantId: unknown, dimensionValue: string): string =>
    groupBy === "plan"
      ? planByTenant.get(String(tenantId ?? "")) ?? "unknown"
      : groupBy === "operation" || groupBy === "service"
        ? dimensionValue
        : String(tenantId ?? "unknown");

  let totalApi = 0;
  let totalExt = 0;
  let totalCost = 0;
  for (const r of apiRows) {
    totalApi += 1;
    const p = usagePayload(r);
    // api calls have no `service` dimension; under groupBy=service they count in totals only
    if (groupBy !== "service") bucket(keyFor(r.tenantId, String(p.operation ?? "unknown"))).apiCalls += 1;
  }
  for (const r of extRows) {
    totalExt += 1;
    const p = usagePayload(r);
    const cost = usageCostCents(p);
    totalCost += cost;
    const g = bucket(keyFor(r.tenantId, String(p.service ?? "unknown")));
    g.externalReasoningCalls += 1;
    g.costCents += cost;
  }

  const all = Array.from(groups.values()).sort((a, b) => a.key.localeCompare(b.key));
  return {
    window: { from, to },
    totals: { apiCalls: totalApi, externalReasoningCalls: totalExt, externalReasoningCostCents: totalCost },
    groupBy,
    data: all.slice(offset, offset + limit),
    pagination: { limit, offset, total: all.length },
    // Honesty: this reads the prunable events_outbox, not a durable rollup (spec §E1, deferred).
    source: "outbox",
    incomplete: true,
  };
}

export function registerTenantAdminRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  // Read surface
  app.get("/admin/tenants", listTenants);
  app.get("/admin/tenants/:id", getTenant);
  app.get("/admin/usage", fleetUsage);
  // Lifecycle
  app.post("/admin/tenants", provisionTenant);
  app.post("/admin/tenants/:id/reactivate", reactivateTenant);
  app.post("/admin/tenants/:id/suspend", suspendTenant);
  app.post("/admin/tenants/:id/offboard", offboardTenant);
  // Usage / recovery / model configs
  app.get("/admin/tenants/:id/usage", tenantUsage);
  app.get("/admin/tenants/:id/recovery-policy", tenantRecoveryPolicy);
  app.put("/admin/tenants/:id/recovery-policy", putTenantRecoveryPolicy);
  app.put("/admin/tenants/:id/model-configs/:service", upsertTenantModelConfig);
  // API keys
  app.post("/admin/tenants/:id/api-keys", issueApiKey);
  app.get("/admin/tenants/:id/api-keys", listApiKeys);
  app.post("/admin/tenants/:id/api-keys/:keyId/rotate", rotateApiKey);
  app.post("/admin/tenants/:id/api-keys/:keyId/revoke", revokeApiKey);
  // Memberships
  app.get("/admin/tenants/:id/memberships", listMemberships);
  app.post("/admin/tenants/:id/memberships", addMembership);
  app.patch("/admin/tenants/:id/memberships/:membershipId", patchMembership);
  app.delete("/admin/tenants/:id/memberships/:membershipId", removeMembership);
}

export const __tenantAdminInternals = {
  deleteTenantScopedRows,
  idParam,
  recoveryPolicyForTenant,
  serializeDeletionCertificate,
  serializeTenantModelConfig,
  tenantProblemIds,
};
