// Tenant context middleware

import type { FastifyRequest } from "fastify";
import { Errors } from "../../application/errors/factories.js";

export interface TenantContext {
  tenantId: string;
  isAdmin: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    tenant?: TenantContext;
  }
}

export function attachTenant(req: FastifyRequest) {
  const subj = (req as unknown as { auth?: { tenantId?: string; role?: string } }).auth || {};
  const resolvedTenantId = subj.tenantId || "problem_studio-single-tenant";
  if (!resolvedTenantId) throw Errors.forbidden("missing tenant claim");
  req.tenant = { tenantId: resolvedTenantId, isAdmin: subj.role === "ops_admin" };
}

export function enforceTenant(rowTenant: string, ctx: TenantContext) {
  if (!ctx) throw Errors.forbidden("no tenant context");
  if (ctx.tenantId !== rowTenant && !ctx.isAdmin) {
    throw Errors.forbidden("cross-tenant access");
  }
}
