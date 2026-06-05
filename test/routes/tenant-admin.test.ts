import { beforeEach, describe, expect, it } from "vitest";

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

    const missingTenant = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${id}-missing/model-configs/canonical_extractor`,
      headers: auth(await opsJwt(signTestJwt)),
      payload: { endpointUrl: "http://unused.local" },
    });
    expect(missingTenant.statusCode, missingTenant.body).toBe(404);
  });

  it("offboards tenants by deleting tenant-owned SQL rows", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const id = suffix();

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
    expect(offboard.json()).toMatchObject({ id, status: "offboarded" });

    const tenantRows = await pool.query('SELECT id FROM "tenants" WHERE id = $1', [id]);
    expect(tenantRows.rows).toEqual([]);
    const problemRows = await pool.query('SELECT id FROM "problems" WHERE tenant_id = $1', [id]);
    expect(problemRows.rows).toEqual([]);

    const deniedRead = await app.inject({
      method: "GET",
      url: `/problems/${created.json().id}`,
      headers: auth(tenantJwt),
    });
    expect(deniedRead.statusCode, deniedRead.body).toBe(403);
  });
});
