// Tenant workspace cloning (ADR-0019) — the pure half.
//
// A guided demo hands every visitor a REAL, writable workspace, which means
// copying a template tenant's graph into a fresh tenant. Two invariants make
// the copy correct rather than merely plausible:
//
//   1. ORDER — a child row cannot be inserted before its parent past a live
//      foreign key, so tables are emitted parent-first (Kahn over the FK DAG).
//      Self-edges are excluded from the ordering and resolved in a second pass.
//   2. REMAPPING — every copied row gets a NEW identity, and every reference
//      is rewritten to the new identity. A copied row still pointing at the
//      template's ids is a cross-tenant reference: precisely the leak tenancy
//      exists to prevent.
//
// Remapping is driven by the SCHEMA's declared foreign keys, never by value
// sniffing. A prose field that happens to contain an id verbatim is data, not
// a reference, and survives a clone byte-identical.
import { getTableColumns, getTableName } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";

/** Map a table's SQL column names to the JS property names rows actually carry. */
function jsKeyBySqlName(table: PgTable): Map<string, string> {
  const out = new Map<string, string>();
  for (const [jsKey, column] of Object.entries(getTableColumns(table))) {
    out.set((column as { name: string }).name, jsKey);
  }
  return out;
}

/**
 * Declared FK columns (JS property names) that hold a row IDENTITY, excluding
 * `tenantId`.
 *
 * A foreign key does not imply a remappable id. Composite keys point at
 * NATURAL keys — `proposed_trials(problem_id, direction_id) → directions(
 * problem_id, direction_id)`, where `direction_id` is a within-problem label
 * like `D-1`, not a row id. Remapping such a column destroys it (no id-map
 * entry exists, so it would be dropped to null against a NOT NULL column);
 * carrying it verbatim is correct, because the identity half of the composite
 * (`problem_id`) IS remapped and the pair still resolves inside the clone.
 *
 * So: a column is remappable only when its FK target column is named `id`.
 * Found live at v7.4.0 — the first template with a planned trial 500'd.
 */
export function referenceColumns(table: PgTable): string[] {
  const bySql = jsKeyBySqlName(table);
  const out = new Set<string>();
  for (const fk of getTableConfig(table).foreignKeys) {
    const reference = fk.reference();
    reference.columns.forEach((column, index) => {
      const target = reference.foreignColumns[index] as { name?: string } | undefined;
      if (target?.name !== "id") return; // natural-key half of a composite FK
      const jsKey = bySql.get((column as { name: string }).name);
      // tenantId names the OWNER, not a graph edge: it is set to the target
      // tenant wholesale, never remapped through the id map.
      if (jsKey && jsKey !== "tenantId") out.add(jsKey);
    });
  }
  return [...out];
}

/** FK columns (JS property names) whose target is the table itself. */
export function selfReferencingColumns(table: PgTable): string[] {
  const self = getTableName(table);
  const bySql = jsKeyBySqlName(table);
  const out = new Set<string>();
  for (const fk of getTableConfig(table).foreignKeys) {
    const reference = fk.reference();
    if (getTableName(reference.foreignTable) !== self) continue;
    reference.columns.forEach((column, index) => {
      if ((reference.foreignColumns[index] as { name?: string } | undefined)?.name !== "id") return;
      const jsKey = bySql.get((column as { name: string }).name);
      if (jsKey) out.add(jsKey);
    });
  }
  return [...out];
}

/**
 * Table names in FK-safe insert order (parents first). Self-edges are ignored
 * — they cannot be satisfied by ordering and are patched in a second pass.
 * A cycle between DISTINCT tables (none today) degrades to a deterministic
 * alphabetical tail rather than throwing: the executor's second pass and the
 * database's own constraints remain the authority.
 */
export function cloneOrder(tables: PgTable[]): string[] {
  const names = new Set(tables.map((t) => getTableName(t)));
  const dependencies = new Map<string, Set<string>>();
  for (const table of tables) {
    const name = getTableName(table);
    const deps = new Set<string>();
    for (const fk of getTableConfig(table).foreignKeys) {
      const parent = getTableName(fk.reference().foreignTable);
      if (parent !== name && names.has(parent)) deps.add(parent);
    }
    dependencies.set(name, deps);
  }

  const ordered: string[] = [];
  const remaining = new Set(names);
  while (remaining.size > 0) {
    const ready = [...remaining]
      .filter((name) => [...(dependencies.get(name) ?? [])].every((parent) => !remaining.has(parent)))
      .sort();
    if (ready.length === 0) {
      ordered.push(...[...remaining].sort());
      break;
    }
    for (const name of ready) {
      ordered.push(name);
      remaining.delete(name);
    }
  }
  return ordered;
}

export interface RemapOptions {
  /** Columns that hold references (scalar or array of ids). */
  referenceColumns: readonly string[];
  /** Reference columns pointing at this same table — nulled here, restored later. */
  selfReferenceColumns: readonly string[];
}

/**
 * Rewrite one row for its new tenant: new identity, references remapped.
 * A reference with no entry in the map is OUT OF SCOPE for this clone and is
 * dropped to null — never left pointing at the source tenant.
 */
export function remapRow(
  row: Record<string, unknown>,
  idMap: ReadonlyMap<string, string>,
  options: RemapOptions,
): Record<string, unknown> {
  const references = new Set(options.referenceColumns);
  const selfReferences = new Set(options.selfReferenceColumns);
  const out: Record<string, unknown> = { ...row };

  if (typeof row.id === "string") out.id = idMap.get(row.id) ?? row.id;

  for (const [key, value] of Object.entries(row)) {
    if (key === "id") continue;
    if (selfReferences.has(key)) {
      out[key] = null;
      continue;
    }
    if (!references.has(key)) continue;
    if (typeof value === "string") {
      out[key] = idMap.get(value) ?? null;
    } else if (Array.isArray(value)) {
      out[key] = value
        .map((element) => (typeof element === "string" ? (idMap.get(element) ?? null) : element))
        .filter((element) => element !== null);
    }
  }
  return out;
}
