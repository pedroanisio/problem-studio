// Tenant context middleware

import type { FastifyRequest } from "fastify";
import { and, eq } from "drizzle-orm";
import { Errors } from "../../application/errors/factories.js";
import { currentDb, withTenant } from "../db.js";
import { memberships, tenants } from "../db/schema.js";

export interface TenantContext {
  tenantId: string;
  role?: string;
  isAdmin: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    tenant?: TenantContext;
  }
}

export function attachTenant(req: FastifyRequest) {
  const subj = (req as unknown as { auth?: { tenantId?: string; role?: string } }).auth || {};
  const resolvedTenantId = subj.tenantId;
  if (!resolvedTenantId) throw Errors.unauthorized("no tenant in credential");
  req.tenant = { tenantId: resolvedTenantId, role: subj.role, isAdmin: subj.role === "ops_admin" };
}

function setRequestRole(req: FastifyRequest, role: string): void {
  req.tenant!.role = role;
  if (req.auth) {
    req.auth.role = role;
    req.auth.roles = [role];
  }
}

async function resolveTenantAccess(req: FastifyRequest): Promise<void> {
  const ctx = req.tenant;
  if (!ctx) throw Errors.forbidden("no tenant context");
  if (ctx.isAdmin) return;

  const rows = await currentDb()
    .select({ status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, ctx.tenantId))
    .limit(1);
  const status = rows[0]?.status;
  if (!status) throw Errors.forbidden("tenant is not provisioned");
  if (status !== "active") throw Errors.forbidden("tenant is not active");

  const userId = req.auth?.id ?? req.auth?.subject;
  if (req.auth?.apiKeyId) {
    setRequestRole(req, req.auth.role ?? "researcher");
    return;
  }
  if (!userId) throw Errors.forbidden("tenant membership is required");
  const membershipRows = await currentDb()
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.tenantId, ctx.tenantId), eq(memberships.userId, userId)))
    .limit(1);
  const membership = membershipRows[0];
  if (!membership) throw Errors.forbidden("tenant membership is required");
  setRequestRole(req, membership.role);
}

export async function withRequestTenant<T>(req: FastifyRequest, fn: () => Promise<T>): Promise<T> {
  if (!req.tenant) throw Errors.forbidden("no tenant context");
  await resolveTenantAccess(req);
  return withTenant(req.tenant.tenantId, req.tenant.role, fn);
}

export function enforceTenant(rowTenant: string, ctx: TenantContext) {
  if (!ctx) throw Errors.forbidden("no tenant context");
  if (ctx.tenantId !== rowTenant && !ctx.isAdmin) {
    throw Errors.forbidden("cross-tenant access");
  }
}
