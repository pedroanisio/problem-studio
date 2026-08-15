// The rules that link the RLS proof's claim to the schema — pure functions.
//
// `tenant-owned-tables.ts` derives WHICH tables the proof covers. These rules
// answer the questions the derivation alone cannot:
//
//   * is every exemption still true, or has the table since gained RLS?
//   * does every table the proof covers actually have a policy in `drizzle/`?
//   * is every exemption's rationale a decision, or just a word?
//   * has a new module started reading a control-plane table from somewhere the
//     exemption's argument does not cover?
//
// Pure functions rather than assertions, for the reason `src/domain/law-parity.ts`
// states: a static check that cannot fail is the characteristic failure mode of
// static checks. The tests run these against deliberately broken inputs first.
import type { RlsExemption } from "./tenant-owned-tables.js";

/** Matches `src/domain/law-parity.ts` — an exclusion needs a reason, not a word. */
export const MIN_RATIONALE = 60;

export interface TenantRlsInputs {
  /** Every table in schema.ts with a `tenant_id` column. */
  tenantOwnedInSchema: readonly string[];
  /** Tables the FORCE-RLS proof iterates. */
  provenTables: readonly string[];
  /** The declared exemptions. */
  exempt: Readonly<Record<string, RlsExemption>>;
  /** Every `drizzle/*.sql` concatenated — migrations are the RLS source of truth. */
  migrationSql: string;
}

function hasStatement(sql: string, table: string, statement: string): boolean {
  const pattern = new RegExp(`ALTER TABLE\\s+"?${table}"?\\s+${statement}`, "i");
  return pattern.test(sql);
}

function tenantPolicyFor(sql: string, table: string): string | undefined {
  const pattern = new RegExp(`CREATE POLICY\\s+"?[A-Za-z0-9_]+"?\\s+ON\\s+"?${table}"?([\\s\\S]*?);`, "i");
  return pattern.exec(sql)?.[1];
}

/**
 * Violations of "the proof's claim and the schema are the same set".
 *
 * T1 — the proof list and the exemptions must partition the tenant-owned tables
 *      (nothing outside both; nothing in both).
 * T2 — an exemption for a table that is not tenant-owned is stale.
 * T3 — a thin rationale is not a decision.
 * T4 — a proven table must actually carry ENABLE + FORCE RLS and a policy that
 *      reads `app.tenant_id` and grants `ops_admin`.
 * T5 — an exempt table that HAS force RLS is a stale exemption from the other
 *      side: it is protected, so it belongs in the proof.
 */
export function tenantRlsCompletenessViolations(inputs: TenantRlsInputs): string[] {
  const violations: string[] = [];
  const { tenantOwnedInSchema, provenTables, exempt, migrationSql } = inputs;

  const owned = new Set(tenantOwnedInSchema);
  const proven = new Set(provenTables);

  for (const table of tenantOwnedInSchema) {
    const isExempt = table in exempt;
    if (!proven.has(table) && !isExempt) {
      violations.push(
        `${table} declares tenant_id but is neither in the RLS proof nor in RLS_EXEMPT_TABLES — the `
          + `proof says "every tenant-owned table" and this one is outside it, silently.`,
      );
    }
    if (proven.has(table) && isExempt) {
      violations.push(`${table} is both proven and exempt — one of the two claims is wrong.`);
    }
  }

  for (const table of provenTables) {
    if (!owned.has(table)) {
      violations.push(
        `${table} is in the RLS proof but declares no tenant_id column in schema.ts — the proof is `
          + `asserting isolation for a table that cannot be tenant-scoped.`,
      );
    }
  }

  for (const [table, exemption] of Object.entries(exempt)) {
    if (!owned.has(table)) {
      violations.push(
        `${table} is exempted from the RLS proof but no longer declares tenant_id — a stale exemption `
          + `masks the next real gap.`,
      );
    }
    if (exemption.rationale.trim().length < MIN_RATIONALE) {
      violations.push(
        `${table}: the exemption rationale is too thin to be a decision — say why FORCE RLS cannot `
          + `hold for this table.`,
      );
    }
    if (hasStatement(migrationSql, table, "FORCE ROW LEVEL SECURITY")) {
      violations.push(
        `${table} is exempted but a migration already FORCEs RLS on it — the exemption is stale and `
          + `the table belongs in the proof.`,
      );
    }
  }

  for (const table of provenTables) {
    if (!hasStatement(migrationSql, table, "ENABLE ROW LEVEL SECURITY")) {
      violations.push(`${table} is in the RLS proof but no migration ENABLEs row level security on it.`);
      continue;
    }
    if (!hasStatement(migrationSql, table, "FORCE ROW LEVEL SECURITY")) {
      violations.push(
        `${table} enables RLS but never FORCEs it — the table owner bypasses the policy, and the `
          + `application connects as the owner outside withTenant.`,
      );
    }
    const policy = tenantPolicyFor(migrationSql, table);
    if (policy === undefined) {
      violations.push(`${table} has RLS enabled but no CREATE POLICY — RLS with no policy denies everything.`);
      continue;
    }
    if (!policy.includes("app.tenant_id")) {
      violations.push(`${table}'s policy does not read app.tenant_id, so it does not isolate by tenant.`);
    }
    if (!policy.includes("ops_admin")) {
      violations.push(
        `${table}'s policy has no explicit ops_admin escape, so the control plane cannot reach it and `
          + `an operator would have to disable RLS to work.`,
      );
    }
  }

  return violations;
}

/** `src/**\/*.ts` path → text, minus the schema file that defines the symbols. */
export type SourceMap = Readonly<Record<string, string>>;

/**
 * Does a module actually USE the table (not merely name it)? Same predicate
 * shape as `test/architecture/leases-are-advisory.test.ts`: a query on the
 * drizzle symbol, or a column read off it. A table's name inside a string
 * literal or a comment is a mention, not a use.
 */
export function usesTable(source: string, symbol: string): boolean {
  const queried = new RegExp(`\\b(?:from|insert|update|delete)\\(\\s*${symbol}\\s*\\)`);
  const column = new RegExp(`\\b${symbol}\\.[A-Za-z_][A-Za-z0-9_]*\\b`);
  return queried.test(source) || column.test(source);
}

/**
 * Violations of "an exempt table is only reachable from the control plane".
 *
 * The exemptions argue that these tables are read before a tenant context
 * exists, or by the ops-admin plane. That argument is only as good as the set
 * of modules it covers, so the set is pinned — in both directions, because a
 * listed module that no longer touches the table is a claim about the system
 * that has stopped being true.
 */
export function rlsExemptAccessViolations(
  exempt: Readonly<Record<string, RlsExemption>>,
  sources: SourceMap,
): string[] {
  const violations: string[] = [];

  for (const [table, exemption] of Object.entries(exempt)) {
    const declared = new Set(exemption.touchedBy);
    const actual = Object.keys(sources)
      .filter((path) => usesTable(sources[path], exemption.symbol))
      .sort();

    for (const path of actual) {
      if (declared.has(path)) continue;
      violations.push(
        `${path} touches ${table}, which is exempt from the RLS proof and not listed in its touchedBy. `
          + `The exemption's argument is that only the control plane reaches this table; a new reader `
          + `either shares that argument (list it) or the table needs a policy.`,
      );
    }
    for (const path of exemption.touchedBy) {
      if (actual.includes(path)) continue;
      violations.push(
        `${table} lists ${path} in touchedBy but that module no longer touches the table — a stale `
          + `entry widens the fence for free.`,
      );
    }
  }

  return violations;
}
