// PL/pgSQL column references, resolved against the drizzle schema — pure rules.
//
// ── THE DEFECT THIS CATCHES ─────────────────────────────────────────────────
//
// `frame_claim_evidence_backstop()` reads `NEW."quality_status"`, `NEW."id"`,
// `e."supports"` and `e."lifecycle"` as STRING LITERALS inside a function body.
// Rename `evidence.supports` in `schema.ts` and:
//
//   * `tsc` passes — the trigger is a SQL string, not TypeScript;
//   * `db:generate` emits the rename happily;
//   * `check:db-generate` passes — the snapshot chain is intact;
//   * the whole pg-mem suite passes — pg-mem models no triggers at all;
//   * in production the C2 backstop errors on every claim write, or worse,
//     silently stops enforcing.
//
// Nothing else in the toolchain links a hand-appended PL/pgSQL body to the
// column it names. This does.
//
// ── WHAT IS AND IS NOT CHECKED ──────────────────────────────────────────────
//
// Only the EFFECTIVE triggers are resolved — the last `CREATE OR REPLACE
// FUNCTION` for each name, and the triggers still installed after every
// `DROP TRIGGER` / `CREATE TRIGGER` in migration order. That is deliberate and
// it is the only sound reading: migrations are immutable history, so a
// one-shot backfill function written in 0022 legitimately names columns that a
// later migration renamed. What must agree with today's schema is what the
// database ENDS UP RUNNING.
//
// This proves a reference RESOLVES. It cannot prove the trigger's logic is
// right — that is what the real-Postgres backstop suite is for. The two are
// complements: this one runs in the default suite with no database at all, so
// a rename is loud on every commit.
export interface Migration {
  /** Repo-relative path, for the failure message. */
  file: string;
  sql: string;
}

export interface PlpgsqlInputs {
  /** `drizzle/*.sql` in migration order. */
  migrations: readonly Migration[];
  /** Table name → column names, from `schema.ts`. */
  columns: Readonly<Record<string, readonly string[]>>;
}

interface EffectiveTrigger {
  name: string;
  table: string;
  fn: string;
  args: string[];
  file: string;
}

const FUNCTION_RE = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([A-Za-z0-9_]+)\s*\([^)]*\)([\s\S]*?)\$\$([\s\S]*?)\$\$/gi;
const CREATE_TRIGGER_RE = /CREATE\s+(?:CONSTRAINT\s+)?TRIGGER\s+"?([A-Za-z0-9_]+)"?([\s\S]*?);/gi;
const DROP_TRIGGER_RE = /DROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?"?([A-Za-z0-9_]+)"?\s+ON\s+"?([A-Za-z0-9_]+)"?/gi;

/** Fold the migrations into the state the database ends up in. */
export function effectiveDatabaseObjects(migrations: readonly Migration[]): {
  functions: Map<string, { body: string; file: string }>;
  triggers: Map<string, EffectiveTrigger>;
} {
  const functions = new Map<string, { body: string; file: string }>();
  const triggers = new Map<string, EffectiveTrigger>();

  for (const { file, sql } of migrations) {
    for (const match of sql.matchAll(FUNCTION_RE)) {
      functions.set(match[1], { body: match[3], file });
    }
    for (const match of sql.matchAll(DROP_TRIGGER_RE)) {
      triggers.delete(`${match[2]}.${match[1]}`);
    }
    for (const match of sql.matchAll(CREATE_TRIGGER_RE)) {
      const name = match[1];
      const tail = match[2];
      const table = /\bON\s+"?([A-Za-z0-9_]+)"?/i.exec(tail)?.[1];
      const execute = /\bEXECUTE\s+(?:FUNCTION|PROCEDURE)\s+([A-Za-z0-9_]+)\s*\(([^)]*)\)/i.exec(tail);
      if (!table || !execute) continue;
      const args = [...execute[2].matchAll(/'([^']*)'/g)].map((m) => m[1]);
      triggers.set(`${table}.${name}`, { name, table, fn: execute[1], args, file });
    }
  }

  return { functions, triggers };
}

/** `NEW."col"`, `OLD.col` — the row the trigger fires for. */
function rowReferences(body: string): string[] {
  return [...body.matchAll(/\b(?:NEW|OLD)\.(?:"([A-Za-z0-9_]+)"|([A-Za-z_][A-Za-z0-9_]*))/gi)].map(
    (m) => m[1] ?? m[2],
  );
}

/** `FROM "evidence" e` / `JOIN claims c` → alias → table. */
function aliasBindings(body: string): Map<string, string> {
  const aliases = new Map<string, string>();
  const pattern = /\b(?:FROM|JOIN)\s+"?([A-Za-z0-9_]+)"?\s+(?:AS\s+)?"?([A-Za-z_][A-Za-z0-9_]*)"?/gi;
  for (const match of body.matchAll(pattern)) {
    const alias = match[2];
    if (/^(where|on|using|set|into|group|order|limit|inner|left|right|full|cross|join)$/i.test(alias)) continue;
    aliases.set(alias, match[1]);
  }
  return aliases;
}

/** `alias."col"` for a bound alias. */
function aliasReferences(body: string, alias: string): string[] {
  const pattern = new RegExp(`\\b${alias}\\.(?:"([A-Za-z0-9_]+)"|([A-Za-z_][A-Za-z0-9_]*))`, "g");
  return [...body.matchAll(pattern)].map((m) => m[1] ?? m[2]);
}

/**
 * Violations of "every column a live trigger names still exists".
 *
 * P1 — a trigger whose function no migration defines.
 * P2 — `NEW.`/`OLD.` referencing a column the trigger's table does not have.
 * P3 — `alias.col` referencing a column its bound table does not have.
 * P4 — a trigger's string arguments must name a real table or a real column on
 *      the trigger's table. The tenant-stamp triggers pass their target column
 *      that way (`stamp_problem_scoped_tenant_id('problem_id')`), so a rename
 *      would otherwise be invisible on both sides.
 */
export function plpgsqlColumnRefViolations(inputs: PlpgsqlInputs): string[] {
  const violations: string[] = [];
  const { functions, triggers } = effectiveDatabaseObjects(inputs.migrations);
  const columnsOf = (table: string): ReadonlySet<string> | undefined => {
    const columns = inputs.columns[table];
    return columns === undefined ? undefined : new Set(columns);
  };

  for (const trigger of [...triggers.values()].sort((a, b) => `${a.table}.${a.name}`.localeCompare(`${b.table}.${b.name}`))) {
    const where = `${trigger.file}: trigger "${trigger.name}" on "${trigger.table}"`;
    const fn = functions.get(trigger.fn);
    if (fn === undefined) {
      violations.push(`${where} executes ${trigger.fn}(), which no migration defines.`);
      continue;
    }
    const tableColumns = columnsOf(trigger.table);
    if (tableColumns === undefined) {
      violations.push(`${where} fires on a table schema.ts does not declare.`);
      continue;
    }

    for (const column of new Set(rowReferences(fn.body))) {
      if (tableColumns.has(column)) continue;
      violations.push(
        `${where} reads NEW/OLD."${column}" in ${trigger.fn}(), but "${trigger.table}" has no such `
          + `column in schema.ts. A rename type-checks, migrates and breaks this trigger at runtime only.`,
      );
    }

    for (const [alias, table] of aliasBindings(fn.body)) {
      const aliasColumns = columnsOf(table);
      if (aliasColumns === undefined) {
        violations.push(`${where}: ${trigger.fn}() queries "${table}", which schema.ts does not declare.`);
        continue;
      }
      for (const column of new Set(aliasReferences(fn.body, alias))) {
        if (aliasColumns.has(column)) continue;
        violations.push(
          `${where}: ${trigger.fn}() reads ${alias}."${column}" from "${table}", which has no such `
            + `column in schema.ts.`,
        );
      }
    }

    for (const arg of trigger.args) {
      if (inputs.columns[arg] !== undefined) continue;
      if (tableColumns.has(arg)) continue;
      violations.push(
        `${where} passes '${arg}' to ${trigger.fn}(), which names neither a table nor a column of `
          + `"${trigger.table}". The tenant-stamp triggers address their column this way, so an `
          + `unresolvable argument is a rename that got halfway.`,
      );
    }
  }

  return violations;
}
