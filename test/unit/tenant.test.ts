// Unit tests for tenant-context attachment and cross-tenant enforcement.
import { describe, it, expect } from "vitest";
import { attachTenant, enforceTenant, type TenantContext } from "../../src/generated/middleware/tenant.js";
import { DomainError } from "../../src/generated/errors.js";

describe("attachTenant", () => {
  it("derives the tenant id from the auth claim", () => {
    const req: any = { auth: { tenantId: "tenant-A", role: "researcher" } };
    attachTenant(req);
    expect(req.tenant).toEqual({ tenantId: "tenant-A", isAdmin: false });
  });
  it("marks ops_admin callers as admin", () => {
    const req: any = { auth: { tenantId: "tenant-A", role: "ops_admin" } };
    attachTenant(req);
    expect(req.tenant.isAdmin).toBe(true);
  });
  it("falls back to the single-tenant id when no claim is present", () => {
    const req: any = {};
    attachTenant(req);
    expect(req.tenant.tenantId).toBe("problem_studio-single-tenant");
    expect(req.tenant.isAdmin).toBe(false);
  });
});

describe("enforceTenant", () => {
  const ctx: TenantContext = { tenantId: "tenant-A", isAdmin: false };
  const adminCtx: TenantContext = { tenantId: "tenant-A", isAdmin: true };

  it("allows access to a row owned by the same tenant", () => {
    expect(() => enforceTenant("tenant-A", ctx)).not.toThrow();
  });
  it("allows an admin to cross tenant boundaries", () => {
    expect(() => enforceTenant("tenant-B", adminCtx)).not.toThrow();
  });
  it("throws forbidden on a cross-tenant access by a non-admin", () => {
    try {
      enforceTenant("tenant-B", ctx);
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("forbidden");
    }
  });
  it("throws forbidden when there is no tenant context", () => {
    try {
      enforceTenant("tenant-A", undefined as unknown as TenantContext);
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as DomainError).errorClass).toBe("forbidden");
    }
  });
});
