// SPECFORGE:GENERATED
// Source: cross_cutting.tenancy_enforcement
// Spec path: /cross_cutting/tenancy_enforcement
// Tenant context middleware

import type { FastifyRequest } from "fastify";
import { DomainError } from "../errors.js";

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
  if (!resolvedTenantId) throw new DomainError("forbidden", "missing tenant claim");
  req.tenant = { tenantId: resolvedTenantId, isAdmin: subj.role === "ops_admin" };
}

export function enforceTenant(rowTenant: string, ctx: TenantContext) {
  if (!ctx) throw new DomainError("forbidden", "no tenant context");
  if (ctx.tenantId !== rowTenant && !ctx.isAdmin) {
    throw new DomainError("forbidden", "cross-tenant access");
  }
}
