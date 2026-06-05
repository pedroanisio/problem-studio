// Unit tests for tenant-context attachment and cross-tenant enforcement.
import { afterEach, describe, it, expect, vi } from "vitest";
import type { TenantContext } from "../../src/generated/middleware/tenant.js";
import { DomainError } from "../../src/generated/errors.js";
import { DataType } from "pg-mem";
import { createPgMemHarness } from "../_helpers/httpHarness.js";

async function tenantModule() {
  return import("../../src/generated/middleware/tenant.js");
}

describe("attachTenant", () => {
  it("derives the tenant id from the auth claim", async () => {
    const { attachTenant } = await tenantModule();
    const req: any = { auth: { tenantId: "tenant-A", role: "researcher" } };
    attachTenant(req);
    expect(req.tenant).toEqual({ tenantId: "tenant-A", role: "researcher", isAdmin: false });
  });
  it("marks ops_admin callers as admin", async () => {
    const { attachTenant } = await tenantModule();
    const req: any = { auth: { tenantId: "tenant-A", role: "ops_admin" } };
    attachTenant(req);
    expect(req.tenant.role).toBe("ops_admin");
    expect(req.tenant.isAdmin).toBe(true);
  });
  it("fails closed when no tenant claim is present", async () => {
    const { attachTenant } = await tenantModule();
    const req: any = {};
    expect(() => attachTenant(req)).toThrowError(DomainError);
    expect(req.tenant).toBeUndefined();
  });
});

describe("withRequestTenant", () => {
  afterEach(() => {
    delete (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__;
    vi.resetModules();
  });

  it("runs the callback inside withTenant using the attached tenant and role", async () => {
    vi.resetModules();
    const { mem, pool } = createPgMemHarness({ seed: false });
    mem.public.registerFunction({
      name: "set_config",
      args: [DataType.text, DataType.text, DataType.bool],
      returns: DataType.text,
      implementation: (_name: string, value: string) => value,
    });
    (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__ = pool;
    await pool.query(
      'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["tenant-A", "Tenant A", "active", "test", new Date(), new Date()],
    );
    await pool.query(
      'INSERT INTO "memberships" ("id","tenant_id","user_id","role","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["membership-A", "tenant-A", "user-A", "researcher", new Date(), new Date()],
    );

    const { withRequestTenant } = await tenantModule();

    const req: any = {
      auth: { id: "user-A", subject: "user-A", role: "researcher", roles: ["researcher"] },
      tenant: { tenantId: "tenant-A", role: "researcher", isAdmin: false },
    };
    await expect(withRequestTenant(req, async () => "ok")).resolves.toBe("ok");
  });

  it("fails closed when the attached tenant has no matching user membership", async () => {
    vi.resetModules();
    const { mem, pool } = createPgMemHarness({ seed: false });
    mem.public.registerFunction({
      name: "set_config",
      args: [DataType.text, DataType.text, DataType.bool],
      returns: DataType.text,
      implementation: (_name: string, value: string) => value,
    });
    (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__ = pool;
    await pool.query(
      'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["tenant-A", "Tenant A", "active", "test", new Date(), new Date()],
    );

    const { withRequestTenant } = await tenantModule();
    const req: any = {
      auth: { id: "user-A", subject: "user-A", role: "researcher", roles: ["researcher"] },
      tenant: { tenantId: "tenant-A", role: "researcher", isAdmin: false },
    };

    await expect(withRequestTenant(req, async () => "nope")).rejects.toMatchObject({ errorClass: "forbidden" });
  });

  it("fails closed when the attached tenant has not been provisioned", async () => {
    vi.resetModules();
    const { mem, pool } = createPgMemHarness({ seed: false });
    mem.public.registerFunction({
      name: "set_config",
      args: [DataType.text, DataType.text, DataType.bool],
      returns: DataType.text,
      implementation: (_name: string, value: string) => value,
    });
    (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__ = pool;

    const { withRequestTenant } = await tenantModule();
    const req: any = { tenant: { tenantId: "missing-tenant", role: "researcher", isAdmin: false } };

    await expect(withRequestTenant(req, async () => "nope")).rejects.toMatchObject({ errorClass: "forbidden" });
  });

  it("fails closed when tenant-bound execution is requested without attached tenant context", async () => {
    const { withRequestTenant } = await import("../../src/generated/middleware/tenant.js");
    await expect(withRequestTenant({} as any, async () => "nope")).rejects.toMatchObject({ errorClass: "forbidden" });
  });
});

describe("enforceTenant", () => {
  const ctx: TenantContext = { tenantId: "tenant-A", isAdmin: false };
  const adminCtx: TenantContext = { tenantId: "tenant-A", isAdmin: true };

  it("allows access to a row owned by the same tenant", async () => {
    const { enforceTenant } = await tenantModule();
    expect(() => enforceTenant("tenant-A", ctx)).not.toThrow();
  });
  it("allows an admin to cross tenant boundaries", async () => {
    const { enforceTenant } = await tenantModule();
    expect(() => enforceTenant("tenant-B", adminCtx)).not.toThrow();
  });
  it("throws forbidden on a cross-tenant access by a non-admin", async () => {
    const { enforceTenant } = await tenantModule();
    try {
      enforceTenant("tenant-B", ctx);
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("forbidden");
    }
  });
  it("throws forbidden when there is no tenant context", async () => {
    const { enforceTenant } = await tenantModule();
    try {
      enforceTenant("tenant-A", undefined as unknown as TenantContext);
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("forbidden");
    }
  });
});
