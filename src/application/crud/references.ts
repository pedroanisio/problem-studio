import { and, eq, inArray } from "drizzle-orm";

import { Errors } from "../errors/factories.js";
import type { EntityDef } from "./entities.js";

const ANY = (x: unknown) => x as any;

export type ReferencePolicy = "STRICT" | "ADVISORY" | "EXTERNAL";
export type ReferenceCardinality = "scalar" | "array";

export interface ReferenceDescriptor {
  field: string;
  target: string;
  targetKey?: string;
  cardinality?: ReferenceCardinality;
  policy: ReferencePolicy;
  scopeField?: string;
}

export interface DanglingAdvisoryReference {
  field: string;
  value: string;
  target: string;
  policy: "ADVISORY";
}

function valuesFor(data: Record<string, unknown>, ref: ReferenceDescriptor): string[] {
  const raw = data[ref.field];
  if (raw == null || raw === "") return [];
  if ((ref.cardinality ?? "scalar") === "array") {
    if (!Array.isArray(raw)) return [];
    return raw.filter((v): v is string => typeof v === "string" && v.length > 0);
  }
  return typeof raw === "string" ? [raw] : [];
}

function byResource(entities: EntityDef[], resource: string): EntityDef {
  const found = entities.find((entity) => entity.resource === resource);
  if (!found) throw new Error(`reference target '${resource}' is not registered`);
  return found;
}

async function existingValues(
  tx: any,
  entities: EntityDef[],
  ref: ReferenceDescriptor,
  data: Record<string, unknown>,
  values: string[],
): Promise<Set<string>> {
  if (!values.length) return new Set();
  const target = byResource(entities, ref.target);
  const table = ANY(target.table);
  const targetKey = ref.targetKey ?? "id";
  const predicates = [inArray(table[targetKey], values)];
  if (ref.scopeField && data[ref.scopeField] != null && table[ref.scopeField]) {
    predicates.push(eq(table[ref.scopeField], data[ref.scopeField] as string));
  }
  const rows = await ANY(tx.select({ value: table[targetKey] }).from(target.table)).where(and(...predicates));
  return new Set((rows as Array<{ value: unknown }>).map((row) => String(row.value)));
}

export async function assertReferencesExist(
  entity: EntityDef,
  data: Record<string, unknown>,
  tx: any,
  entities: EntityDef[],
): Promise<DanglingAdvisoryReference[]> {
  const warnings: DanglingAdvisoryReference[] = [];
  for (const ref of entity.references ?? []) {
    if (ref.policy === "EXTERNAL") continue;
    const values = valuesFor(data, ref);
    if (!values.length) continue;
    const existing = await existingValues(tx, entities, ref, data, values);
    const missing = values.filter((value) => !existing.has(value));
    if (!missing.length) continue;
    if (ref.policy === "STRICT") {
      throw Errors.referenceNotFound({ field: ref.field, value: missing[0], target: ref.target });
    }
    for (const value of missing) {
      warnings.push({ field: ref.field, value, target: ref.target, policy: "ADVISORY" });
    }
  }
  return warnings;
}
