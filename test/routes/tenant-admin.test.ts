import { beforeEach, describe, expect, it } from "vitest";
import { getTableName } from "drizzle-orm";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

let seq = 0;
const suffix = () => `tenant-admin-${Date.now()}-${seq++}`;
const auth = (jwt: string) => ({ authorization: "Bearer " + jwt });

beforeEach(() => __resetRateLimit());

async function opsJwt(signTestJwt: (claims?: Record<string, unknown>) => Promise<string>) {
  return signTestJwt({
    tenant_id: "ops-tenant",
    role: "ops_admin",
    roles: ["admin"],
    sub: `ops-${suffix()}`,
  });
}

async function tenantAdminInternals() {
  await getRouteHarness();
  return (await import("../../src/application/tenancy/routes.js")).__tenantAdminInternals;
}

describe("tenant admin offboarding helpers", () => {
  it("rejects missing tenant id path params", async () => {
    const __tenantAdminInternals = await tenantAdminInternals();
    expect(() => __tenantAdminInternals.idParam({ params: {} } as any)).toThrow("tenant id path parameter is required");
  });

  it("retries tenant-scoped deletes after transient FK ordering violations", async () => {
    const __tenantAdminInternals = await tenantAdminInternals();
    const attempts: Record<string, number> = {};
    const database = {
      delete(table: any) {
        const tableName = getTableName(table);
        return {
          async where() {
            attempts[tableName] = (attempts[tableName] ?? 0) + 1;
            if (tableName === "agents" && attempts[tableName] === 1) {
              throw { code: "23503" };
            }
          },
        };
      },
    };

    await __tenantAdminInternals.deleteTenantScopedRows(database as any, "tenant-with-fk-ordering");

    expect(attempts.agents).toBe(2);
  });

  it("propagates non-FK delete failures during offboarding cleanup", async () => {
    const __tenantAdminInternals = await tenantAdminInternals();
    const database = {
      delete() {
        return {
          async where() {
            throw { code: "XX001" };
          },
        };
      },
    };

    await expect(
      __tenantAdminInternals.deleteTenantScopedRows(database as any, "tenant-delete-error"),
    ).rejects.toMatchObject({ code: "XX001" });
  });

  it("serializes retained certificate and model config rows that already use wire timestamps", async () => {
    const __tenantAdminInternals = await tenantAdminInternals();

    expect(__tenantAdminInternals.serializeDeletionCertificate({
      id: "cert-1",
      deletedTenantId: "tenant-1",
      tenantName: "Tenant One",
      status: "completed",
      deletedAt: "2026-06-05T00:00:00.000Z",
      backupExpiresAt: "2026-07-05T00:00:00.000Z",
      backupExpiryWindowDays: 30,
      verificationSummary: {
        sqlResidualRows: 0,
        sqlResidualRowsByTable: {},
        graphDeletion: {
          configured: false,
          skipped: true,
          attempted: 0,
          deleted: 0,
          failed: 0,
          problemGraphCount: 0,
        },
      },
      createdAt: "2026-06-05T00:00:00.000Z",
    })).toMatchObject({
      tenantId: "tenant-1",
      requestedBy: null,
      deletedAt: "2026-06-05T00:00:00.000Z",
      backupExpiresAt: "2026-07-05T00:00:00.000Z",
      createdAt: "2026-06-05T00:00:00.000Z",
    });

    expect(__tenantAdminInternals.serializeTenantModelConfig({
      id: "model-1",
      tenantId: "tenant-1",
      service: "owl_reasoner",
      endpointUrl: "http://reasoner.local",
      authHeaderName: "authorization",
      apiKeyEnvVar: "",
      enabled: true,
      createdAt: "2026-06-05T00:00:00.000Z",
      updatedAt: "2026-06-05T00:00:00.000Z",
    })).toMatchObject({
      apiKeyConfigured: false,
      createdAt: "2026-06-05T00:00:00.000Z",
      updatedAt: "2026-06-05T00:00:00.000Z",
    });
  });
});

describe("tenant admin control plane", () => {
  it("provisions a usable tenant with an owner membership", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const ownerUserId = `owner-${id}`;

    const provision = await app.inject({
      method: "POST",
      url: "/admin/tenants",
      headers: auth(await opsJwt(signTestJwt)),
      payload: { id, name: "Tenant Admin Test", plan: "team", ownerUserId },
    });

    expect(provision.statusCode, provision.body).toBe(201);
    expect(provision.json()).toMatchObject({
      tenant: { id, name: "Tenant Admin Test", plan: "team", status: "active" },
      ownerMembership: { tenantId: id, userId: ownerUserId, role: "admin" },
    });

    const tenantRows = await pool.query('SELECT id, status, plan FROM "tenants" WHERE id = $1', [id]);
    expect(tenantRows.rows).toEqual([{ id, status: "active", plan: "team" }]);

    const tenantJwt = await signTestJwt({
      tenant_id: id,
      role: "researcher",
      roles: ["researcher"],
      sub: ownerUserId,
    });
    const createProblem = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(tenantJwt),
      payload: { title: "Provisioned tenant can work", domain: "math", target: "proof" },
    });
    expect(createProblem.statusCode, createProblem.body).toBe(201);
    expect(createProblem.json().tenantId).toBe(id);
  });

  it("requires platform operator authority for tenant lifecycle changes", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const userJwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "admin",
      roles: ["admin"],
      sub: `tenant-admin-denied-${suffix()}`,
    });

    const denied = await app.inject({
      method: "POST",
      url: "/admin/tenants",
      headers: auth(userJwt),
      payload: { id: suffix(), name: "Denied tenant" },
    });

    expect(denied.statusCode, denied.body).toBe(403);
  });

  it("suspends tenants fail-closed for application-plane access", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();

    const provision = await app.inject({
      method: "POST",
      url: "/admin/tenants",
      headers: auth(await opsJwt(signTestJwt)),
      payload: { id, name: "Suspendable tenant", ownerUserId: `owner-${id}` },
    });
    expect(provision.statusCode, provision.body).toBe(201);

    const tenantJwt = await signTestJwt({
      tenant_id: id,
      role: "researcher",
      roles: ["researcher"],
      sub: `researcher-${id}`,
    });
    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(tenantJwt),
      payload: { title: "Before suspension", domain: "math", target: "proof" },
    });
    expect(created.statusCode, created.body).toBe(201);

    const suspend = await app.inject({
      method: "POST",
      url: `/admin/tenants/${id}/suspend`,
      headers: auth(await opsJwt(signTestJwt)),
    });
    expect(suspend.statusCode, suspend.body).toBe(200);
    expect(suspend.json()).toMatchObject({ id, status: "suspended" });

    const deniedRead = await app.inject({
      method: "GET",
      url: `/problems/${created.json().id}`,
      headers: auth(tenantJwt),
    });
    expect(deniedRead.statusCode, deniedRead.body).toBe(403);
  });

  it("stores tenant model endpoint config with only a secret environment reference", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const id = suffix();

    const provision = await app.inject({
      method: "POST",
      url: "/admin/tenants",
      headers: auth(await opsJwt(signTestJwt)),
      payload: { id, name: "Model configured tenant", ownerUserId: `owner-${id}` },
    });
    expect(provision.statusCode, provision.body).toBe(201);

    const configured = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/model-configs/canonical_extractor`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: {
        endpointUrl: "http://tenant-extractor.local",
        apiKeyEnvVar: "TENANT_ALPHA_EXTRACTOR_KEY",
        authHeaderName: "x-api-key",
      },
    });
    expect(configured.statusCode, configured.body).toBe(200);
    expect(configured.json()).toMatchObject({
      tenantId: id,
      service: "canonical_extractor",
      endpointUrl: "http://tenant-extractor.local",
      authHeaderName: "x-api-key",
      apiKeyConfigured: true,
      enabled: true,
    });
    expect(configured.body).not.toContain("TENANT_ALPHA_EXTRACTOR_KEY");
    expect(configured.body).not.toContain("apiKeyEnvVar");

    const stored = await pool.query(
      'SELECT tenant_id, service, endpoint_url, api_key_env_var, auth_header_name, enabled FROM "tenant_model_configs" WHERE tenant_id = $1',
      [id],
    );
    expect(stored.rows).toEqual([
      {
        tenant_id: id,
        service: "canonical_extractor",
        endpoint_url: "http://tenant-extractor.local",
        api_key_env_var: "TENANT_ALPHA_EXTRACTOR_KEY",
        auth_header_name: "x-api-key",
        enabled: true,
      },
    ]);

    const updated = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/model-configs/canonical_extractor`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: {
        endpointUrl: "http://tenant-extractor-v2.local",
        enabled: false,
      },
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json()).toMatchObject({
      tenantId: id,
      service: "canonical_extractor",
      endpointUrl: "http://tenant-extractor-v2.local",
      authHeaderName: "authorization",
      apiKeyConfigured: false,
      enabled: false,
    });

    const updatedStored = await pool.query(
      'SELECT tenant_id, service, endpoint_url, api_key_env_var, auth_header_name, enabled FROM "tenant_model_configs" WHERE tenant_id = $1',
      [id],
    );
    expect(updatedStored.rows).toEqual([
      {
        tenant_id: id,
        service: "canonical_extractor",
        endpoint_url: "http://tenant-extractor-v2.local",
        api_key_env_var: null,
        auth_header_name: "authorization",
        enabled: false,
      },
    ]);

    const invalid = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/model-configs/random_provider`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { endpointUrl: "http://unused.local" },
    });
    expect(invalid.statusCode, invalid.body).toBe(422);

    const malformed = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/model-configs/canonical_extractor`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { endpointUrl: "not-a-url", apiKeyEnvVar: "1BAD_SECRET_REF" },
    });
    expect(malformed.statusCode, malformed.body).toBe(422);

    const missingBody = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}/model-configs/canonical_extractor`,
      headers: auth(await opsJwt(signTestJwt)),
    });
    expect(missingBody.statusCode, missingBody.body).toBe(422);

    const missingTenant = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}-missing/model-configs/canonical_extractor`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { endpointUrl: "http://unused.local" },
    });
    expect(missingTenant.statusCode, missingTenant.body).toBe(404);
  });

  it("exposes env-backed backup and disaster-recovery targets for a tenant", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const previous = {
      TENANT_BACKUP_EXPIRY_WINDOW_DAYS: process.env.TENANT_BACKUP_EXPIRY_WINDOW_DAYS,
      TENANT_BACKUP_RPO_MINUTES: process.env.TENANT_BACKUP_RPO_MINUTES,
      TENANT_BACKUP_RTO_MINUTES: process.env.TENANT_BACKUP_RTO_MINUTES,
      TENANT_RESTORE_DRILL_INTERVAL_DAYS: process.env.TENANT_RESTORE_DRILL_INTERVAL_DAYS,
    };

    try {
      process.env.TENANT_BACKUP_EXPIRY_WINDOW_DAYS = "45";
      process.env.TENANT_BACKUP_RPO_MINUTES = "10";
      process.env.TENANT_BACKUP_RTO_MINUTES = "120";
      process.env.TENANT_RESTORE_DRILL_INTERVAL_DAYS = "30";

      const provision = await app.inject({
        method: "POST",
        url: "/admin/tenants",
        headers: auth(await opsJwt(signTestJwt)),
        payload: { id, name: "Recovery policy tenant", ownerUserId: `owner-${id}` },
      });
      expect(provision.statusCode, provision.body).toBe(201);

      const policy = await app.inject({
        method: "GET",
        url: `/admin/tenants/${id}/recovery-policy`,
        headers: auth(await opsJwt(signTestJwt)),
      });
      expect(policy.statusCode, policy.body).toBe(200);
      expect(policy.json()).toEqual({
        tenantId: id,
        backup: {
          pitrRequired: true,
          backupExpiryWindowDays: 45,
          rpoMinutes: 10,
          rtoMinutes: 120,
          restoreDrillIntervalDays: 30,
        },
        enforcement: "advisory",
        source: "platform_default",
      });

      const missing = await app.inject({
        method: "GET",
        url: `/admin/tenants/${id}-missing/recovery-policy`,
        headers: auth(await opsJwt(signTestJwt)),
      });
      expect(missing.statusCode, missing.body).toBe(404);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("offboards tenants by deleting tenant-owned SQL rows and retaining a deletion certificate", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const id = suffix();
    const previousFusekiUrl = process.env.FUSEKI_URL;
    delete process.env.FUSEKI_URL;

    try {
      const provision = await app.inject({
        method: "POST",
        url: "/admin/tenants",
        headers: auth(await opsJwt(signTestJwt)),
        payload: { id, name: "Offboarded tenant", ownerUserId: `owner-${id}` },
      });
      expect(provision.statusCode, provision.body).toBe(201);

      const tenantJwt = await signTestJwt({
        tenant_id: id,
        role: "researcher",
        roles: ["researcher"],
        sub: `researcher-${id}`,
      });
      const created = await app.inject({
        method: "POST",
        url: "/problems",
        headers: auth(tenantJwt),
        payload: { title: "Delete me", domain: "math", target: "proof" },
      });
      expect(created.statusCode, created.body).toBe(201);

      const offboard = await app.inject({
        method: "POST",
        url: `/admin/tenants/${id}/offboard`,
        headers: auth(await opsJwt(signTestJwt)),
      });
      expect(offboard.statusCode, offboard.body).toBe(200);
      const offboardBody = offboard.json();
      expect(offboardBody).toMatchObject({
        id,
        status: "offboarded",
        deletionCertificate: {
          tenantId: id,
          tenantName: "Offboarded tenant",
          status: "completed",
          backupExpiryWindowDays: 30,
          verificationSummary: {
            sqlResidualRows: 0,
            sqlResidualRowsByTable: {},
            graphDeletion: {
              configured: false,
              skipped: true,
              attempted: 0,
              deleted: 0,
              failed: 0,
              problemGraphCount: 1,
            },
          },
        },
      });
      expect(offboardBody.deletionCertificate.id).toEqual(expect.any(String));
      expect(Date.parse(offboardBody.deletionCertificate.deletedAt)).not.toBeNaN();
      expect(Date.parse(offboardBody.deletionCertificate.backupExpiresAt)).not.toBeNaN();
      expect(Date.parse(offboardBody.deletionCertificate.backupExpiresAt)).toBeGreaterThan(
        Date.parse(offboardBody.deletionCertificate.deletedAt),
      );

      const tenantRows = await pool.query('SELECT id FROM "tenants" WHERE id = $1', [id]);
      expect(tenantRows.rows).toEqual([]);
      const problemRows = await pool.query('SELECT id FROM "problems" WHERE tenant_id = $1', [id]);
      expect(problemRows.rows).toEqual([]);
      const certificateRows = await pool.query(
        'SELECT id, tenant_id, tenant_name, status, backup_expiry_window_days, verification_summary FROM "tenant_deletion_certificates" WHERE tenant_id = $1',
        [id],
      );
      expect(certificateRows.rows).toHaveLength(1);
      expect(certificateRows.rows[0]).toMatchObject({
        id: offboardBody.deletionCertificate.id,
        tenant_id: id,
        tenant_name: "Offboarded tenant",
        status: "completed",
        backup_expiry_window_days: 30,
      });
      expect(certificateRows.rows[0].verification_summary).toMatchObject({
        sqlResidualRows: 0,
        sqlResidualRowsByTable: {},
        graphDeletion: {
          configured: false,
          skipped: true,
          attempted: 0,
          deleted: 0,
          failed: 0,
          problemGraphCount: 1,
        },
      });

      const deniedRead = await app.inject({
        method: "GET",
        url: `/problems/${created.json().id}`,
        headers: auth(tenantJwt),
      });
      expect(deniedRead.statusCode, deniedRead.body).toBe(403);
    } finally {
      if (previousFusekiUrl === undefined) delete process.env.FUSEKI_URL;
      else process.env.FUSEKI_URL = previousFusekiUrl;
    }
  });
});
