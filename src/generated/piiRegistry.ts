// PII registry (data_model field classifications).
//
// This module is the authoritative source for which field names carry the
// classification `pii` per spec. Three downstream concerns consume it:
//
//   1. observability.ts configures pino with the union of these names as
//      `redact` paths so PII never appears in log output.
//   2. The mvp outbox stub redacts payloads before logging the would-be
//      event (production persists raw payloads to the outbox table; that
//      table is the bounded data plane and is governed separately).
//   3. The OpenAPI emitter annotates each PII property with `x-pii: true`
//      so generated clients can surface the contract at the API edge.

export const PII_FIELDS_BY_ENTITY: Readonly<Record<string, readonly string[]>> = {
  Agent: ["email", "organization", "credentials", "notes"],
} as const;
export const PII_FIELDS_BY_COMMAND: Readonly<Record<string, readonly string[]>> = {} as const;
export const PII_FIELDS_BY_QUERY: Readonly<Record<string, readonly string[]>> = {} as const;
export const PII_FIELDS_BY_EVENT: Readonly<Record<string, readonly string[]>> = {} as const;

/**
 * Union of every spec-classified PII field name. Pino consumes this as
 * `redact.paths`; the redact() helper consumes it for ad-hoc payload
 * masking outside the logger.
 */
export const PII_FIELD_NAMES: readonly string[] = ["email", "organization", "credentials", "notes"] as const;

const PII_SET: ReadonlySet<string> = new Set(PII_FIELD_NAMES);
const REDACTED = "[REDACTED]" as const;

/**
 * Pure, structure-preserving redaction. Replaces values whose key matches
 * any PII field name with `[REDACTED]` at any depth. Arrays are walked
 * elementwise; non-PII keys pass through unchanged. The original input is
 * not mutated.
 */
export function redact<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((v) => redact(v)) as unknown as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (PII_SET.has(k)) {
        out[k] = REDACTED;
      } else {
        out[k] = redact(v);
      }
    }
    return out as unknown as T;
  }
  return value;
}

/** True if any field on the named entity / command / event carries the pii classification. */
export function hasPii(scope: "entity" | "command" | "query" | "event", name: string): boolean {
  const map =
    scope === "entity" ? PII_FIELDS_BY_ENTITY :
    scope === "command" ? PII_FIELDS_BY_COMMAND :
    scope === "query" ? PII_FIELDS_BY_QUERY : PII_FIELDS_BY_EVENT;
  return Array.isArray(map[name]) && map[name].length > 0;
}
