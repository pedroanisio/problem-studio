// Does the published read schema admit everything the service actually sends?
//
// ── THE SILENT HALF OF A CONTRACT ───────────────────────────────────────────
//
// `serializeRow` (src/application/route-helpers.ts) returns EVERY non-null
// column of the selected row. The read schema, by contrast, is assembled from
// the create schema plus whatever an entity lists in `serverReadFields`. Any
// column outside that union is returned by the server and absent from the
// contract.
//
// Nothing failed when that happened, and that is the whole finding. The SDK's
// generated Zod objects are NON-STRICT, so an undeclared field is not an error
// — it is dropped. The consumer receives a clean, well-typed object with a fact
// missing from it. `quarantined` was invisible to typed consumers until 5.0.2
// exactly this way, and the guards written afterwards pin fields BY NAME: they
// cover what someone thought to pin, which is the definition of a guard that
// cannot catch the next one.
//
// This rule closes the class instead of the instance: every returned column must
// be declared, or declared UNPUBLISHED with a reason.
export interface ReadContractEntity {
  /** Entity name — the components.schemas key. */
  name: string;
  /** REST resource segment. */
  resource: string;
  /** Drizzle column property names, i.e. exactly what serializeRow can emit. */
  columns: readonly string[];
  /** Property names the published read schema declares. */
  declared: readonly string[];
}

/**
 * Columns the service returns but deliberately does not publish, each with the
 * reason. Empty today and worth keeping that way: a field worth returning is a
 * field worth declaring, and the alternative to declaring it is not returning
 * it. An entry here says "consumers must not rely on this", which is a claim
 * that has to be argued rather than assumed.
 */
export type UnpublishedColumns = Readonly<Record<string, string>>;

/** `Entity.column` — the key an exemption is written under. */
export function columnKey(entity: string, column: string): string {
  return `${entity}.${column}`;
}

/**
 * Violations of "the contract admits what the server sends".
 *
 * R1 — a returned column that is neither declared nor declared-unpublished.
 * R2 — a declared property that is not a column and not a known derived field,
 *      i.e. the contract promising something no read can produce.
 * R3 — an unpublished-column exemption for a column that no longer exists, or
 *      that the schema now declares (stale in either direction).
 * R4 — a rationale too thin to be a decision.
 */
export function readContractViolations(
  entities: readonly ReadContractEntity[],
  unpublished: UnpublishedColumns,
  derived: readonly string[] = [],
  minRationale = 60,
): string[] {
  const violations: string[] = [];
  const live = new Set<string>();
  const declaredKeys = new Set<string>();

  for (const entity of entities) {
    const declared = new Set(entity.declared);
    const columns = new Set(entity.columns);

    for (const column of entity.columns) {
      const key = columnKey(entity.name, column);
      if (declared.has(column)) {
        declaredKeys.add(key);
        continue;
      }
      live.add(key);
      if (unpublished[key] !== undefined) continue;
      violations.push(
        `${entity.name} (GET /${entity.resource}) returns "${column}" — serializeRow emits every non-null `
          + `column — but the read schema does not declare it. A generated consumer schema is non-strict, so `
          + `it drops the field silently instead of failing. Declare it in serverReadFields, or record why `
          + `consumers must not see it.`,
      );
    }

    for (const property of entity.declared) {
      if (columns.has(property) || derived.includes(property)) continue;
      violations.push(
        `${entity.name} declares "${property}" in its read schema, but the table has no such column and it `
          + `is not a known derived field — the contract promises something no read can produce.`,
      );
    }
  }

  for (const [key, reason] of Object.entries(unpublished)) {
    if (declaredKeys.has(key)) {
      violations.push(`${key} is recorded as unpublished but the read schema now declares it — a stale exemption.`);
      continue;
    }
    if (!live.has(key)) {
      violations.push(`${key} is recorded as unpublished but no entity returns such a column — a stale exemption.`);
      continue;
    }
    if (reason.trim().length < minRationale) {
      violations.push(`${key}: say why a field the server returns must stay outside the published contract.`);
    }
  }

  return violations.sort();
}
