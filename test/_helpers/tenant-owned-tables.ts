// Which tables the RLS proof must cover — DERIVED from the schema, not restated.
//
// ── THE DEFECT THIS REPLACES ────────────────────────────────────────────────
//
// `tenant-rls.postgres.test.ts` had a 54-entry literal array and two tests
// titled "every tenant-owned table". "Every" meant "every entry in the array
// above". Sixty-two tables carry a `tenant_id` column, so eight were outside
// the proof's reach — and a sixty-third added tomorrow would have extended the
// gap with no signal at all.
//
// ADR-0023 §5 already found this defect once, mirrored: three tables were
// LISTED but never SEEDED, so their isolation was unproven rather than broken.
// A hand-written mirror failing in both directions inside one release is the
// argument for a generator, not for another careful review.
//
// ── THE EXEMPTION LIST IS THE DELIVERABLE ───────────────────────────────────
//
// A tenant-owned table outside the FORCE-RLS proof is not automatically a bug —
// six of them are control-plane tables the identity path reads BEFORE any
// tenant context exists. But it must be DECLARED, with the reason, and checked
// in BOTH directions: an exemption for a table that has since gained RLS is a
// stale claim about the system and would mask the next real gap. This is the
// `UNDETECTED_LAWS` / `AUDIT_EXEMPT_MUTATORS` idiom (src/domain/law-parity.ts)
// applied to the one list that had not yet adopted it.
import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";

import * as schema from "../../src/generated/db/schema.js";

/** A declared reason a tenant-owned table sits outside the FORCE-RLS proof. */
export interface RlsExemption {
  /** Why FORCE RLS cannot hold here. Checked for substance, not just presence. */
  rationale: string;
  /** The drizzle symbol, so the access-site fence can find its call sites. */
  symbol: string;
  /**
   * Every module allowed to touch it. Checked in BOTH directions: a new module
   * reading an exempt table is a design change that has to be argued, and a
   * listed module that no longer touches it is a stale claim.
   */
  touchedBy: readonly string[];
}

/**
 * Tenant-owned tables that are NOT part of the FORCE-RLS proof.
 *
 * The shared reason, stated once: `withTenant` is what sets `app.tenant_id`,
 * and every RLS policy in `drizzle/` is `tenant_id = current_setting(
 * 'app.tenant_id', true) OR current_setting('app.role', true) = 'ops_admin'`.
 * The control plane (`/auth/*`, `/tenant/*`, `/admin/*`) deliberately runs
 * OUTSIDE `withTenant` — it has to, because it is what resolves which tenant is
 * acting. Under FORCE RLS those paths would evaluate the policy with
 * `app.tenant_id` unset, `NULL = tenant_id` is not true, and login would return
 * nothing. Per-table specifics below.
 *
 * ⚠ RESIDUAL RISK, RECORDED RATHER THAN HIDDEN: migration
 * `0025_grant_app_role_infra_tables.sql` grants `problem_studio_app` SELECT/
 * INSERT/UPDATE/DELETE on ALL TABLES IN SCHEMA public. These six therefore have
 * no RLS *and* are reachable by the tenant-scoped role. Nothing in the
 * application reaches them from inside a tenant transaction today — that is
 * what `touchedBy` fences — but the fence is an application-layer argument, not
 * a database one. Closing it properly means non-FORCE `ENABLE ROW LEVEL
 * SECURITY` (which binds `problem_studio_app` while leaving the owner-role
 * control plane working); that is a schema change with its own migration and
 * proof, and it is NOT what this list asserts.
 */
export const RLS_EXEMPT_TABLES: Readonly<Record<string, RlsExemption>> = {
  users: {
    rationale:
      "ADR-0018 §4, recorded exemption: login resolves email → user BEFORE any tenant context exists, "
      + "so a policy reading app.tenant_id could never be satisfied on the one query that has to work "
      + "first. `tenantId` on the row names the personal tenant; FK cascade covers offboarding.",
    symbol: "users",
    touchedBy: ["src/application/auth/routes.ts"],
  },
  memberships: {
    rationale:
      "Resolved BEFORE withTenant by design: `resolveTenantAccess` reads the membership to decide "
      + "WHICH role the tenant transaction will run as (src/generated/middleware/tenant.ts). A policy "
      + "keyed on app.tenant_id would have to be satisfied by the query that determines app.tenant_id.",
    symbol: "memberships",
    touchedBy: [
      "src/application/auth/routes.ts",
      "src/application/tenancy/routes.ts",
      "src/generated/middleware/tenant.ts",
    ],
  },
  api_keys: {
    rationale:
      "The credential lookup that ESTABLISHES the tenant: middleware/auth.ts resolves a presented key "
      + "to its tenant before any tenant context exists, exactly like login. The self-service surface "
      + "(/tenant/api-keys) is bearer-only and identity-bound per ADR-0018 §3, also outside withTenant.",
    symbol: "apiKeys",
    touchedBy: [
      "src/application/auth/routes.ts",
      "src/application/demo/routes.ts",
      "src/application/tenancy/routes.ts",
      "src/generated/middleware/auth.ts",
    ],
  },
  tenant_model_configs: {
    rationale:
      "Control-plane configuration with a mixed read path: written and listed by the owner-role "
      + "control plane (/tenant/model-configs, /admin/*) outside withTenant, and read INSIDE a tenant "
      + "transaction by the reasoning and source-resolver paths. FORCE RLS would break the first half; "
      + "the second half already filters on tenantId explicitly.",
    symbol: "tenantModelConfigs",
    touchedBy: [
      "src/application/auth/routes.ts",
      "src/application/quotations/tenant-source-config.ts",
      "src/application/reasoning/routes.ts",
      "src/application/tenancy/routes.ts",
    ],
  },
  tenant_recovery_policies: {
    rationale:
      "Ops-admin control plane only (ADR-0018 §5): the recovery window for a tenant is administered "
      + "through /admin/*, which is bearer-only ops_admin and never enters a tenant transaction. A "
      + "tenant may not read or set the policy governing its own deletion.",
    symbol: "tenantRecoveryPolicies",
    touchedBy: ["src/application/tenancy/routes.ts"],
  },
  // NOTE ON THESE TWO: neither appeared in the drift-risk map's list of six.
  // That list was grepped for `tenantId: text("tenant_id")`, and these spell the
  // property differently — `tenant_id: text("tenant_id")` on idempotency_keys,
  // `deletedTenantId: text("tenant_id")` on tenant_deletion_certificates. The
  // derivation reads the drizzle metadata instead of the source text, which is
  // exactly why it found two tables a careful reading of the same file missed.
  idempotency_keys: {
    rationale:
      "Request-replay infrastructure, not workspace content. The middleware reads and writes it on the "
      + "module-level `db` handle OUTSIDE any tenant transaction (src/generated/middleware/idempotency.ts) "
      + "— it answers 'has this exact request been served' before the handler that would open one. Its "
      + "primary key already leads with tenant_id, so the lookup is tenant-scoped by construction.",
    symbol: "idempotencyKeys",
    touchedBy: ["src/generated/middleware/idempotency.ts"],
  },
  tenant_deletion_certificates: {
    rationale:
      "The certificate OUTLIVES its tenant by design: it is written when a tenant is deleted and read by "
      + "the ops-admin plane afterwards to prove the deletion happened and when the backup expires. A "
      + "`tenant_id = app.tenant_id` policy would be unsatisfiable — no session can ever act as the "
      + "deleted tenant — so the row would become unreadable by everyone the moment it mattered.",
    symbol: "tenantDeletionCertificates",
    touchedBy: ["src/application/tenancy/routes.ts"],
  },
  events_outbox: {
    rationale:
      "Infrastructure, and its `tenant_id` is NULLABLE by construction — system events have no tenant. "
      + "A `tenant_id = app.tenant_id` policy is unsatisfiable for those rows, so enqueueing one inside "
      + "a tenant transaction would start failing. The webhook worker also drains it ACROSS tenants on "
      + "the owner role, which the same policy would stall.",
    symbol: "eventsOutbox",
    touchedBy: [
      "src/application/frame/session-feed.ts",
      "src/application/reasoning/routes.ts",
      "src/application/tenancy/routes.ts",
      "src/generated/outbox.ts",
      "src/generated/webhooks/worker.ts",
    ],
  },
};

/** Every table in `schema.ts` that declares a `tenant_id` column. */
export function tenantOwnedTablesInSchema(): readonly string[] {
  return Object.values(schema)
    .filter((value): value is PgTable => is(value, PgTable))
    .map((table) => getTableConfig(table))
    .filter((config) => config.columns.some((column) => column.name === "tenant_id"))
    .map((config) => config.name)
    .sort();
}

/** Table name → its DB column names, for the PL/pgSQL reference guard. */
export function schemaColumnsByTable(): Readonly<Record<string, readonly string[]>> {
  const columns: Record<string, readonly string[]> = {};
  for (const value of Object.values(schema)) {
    if (!is(value, PgTable)) continue;
    const config = getTableConfig(value);
    columns[config.name] = config.columns.map((column) => column.name);
  }
  return columns;
}

/**
 * The tables the RLS proof must cover: every tenant-owned table, minus the
 * declared exemptions. Adding a 61st tenant-owned table puts it in this list on
 * the next run — which fails the proof until it is seeded or exempted, and that
 * failure is the entire point.
 */
export const tenantOwnedTables: readonly string[] = tenantOwnedTablesInSchema().filter(
  (table) => !(table in RLS_EXEMPT_TABLES),
);
