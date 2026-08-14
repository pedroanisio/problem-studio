import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ENTITIES } from "../src/application/crud/entities.js";
import { ERROR_REGISTRY } from "../src/generated/errors.js";

const NON_REFERENCE_FIELDS = new Set([
  // ADR-0013: transient use-gate field on justification-sets — names the acting
  // session for the disposition check, stripped before storage (never a stored ref).
  "frameSessionId",
  "addedAt",
  "basis",
  "blockedBy",
  "claimedAt",
  "confidenceLevel",
  "directionId",
  "evidence",
  "evidenceConsidered",
  "evidenceType",
  "evidenceTypeWhenTriggered",
  "failureAt",
  "firstSeen",
  "lastSeen",
  "originalId",
  "producedEvidence",
  "sourceId",
  "toolRef",
  "verdictBasis",
]);

function shapeOf(schema: z.ZodTypeAny): Record<string, unknown> {
  const def = (schema as any)._def;
  const shape = typeof def.shape === "function" ? def.shape() : def.shape;
  return shape ?? {};
}

function isReferenceShaped(field: string): boolean {
  return (
    field === "parent" ||
    field === "discharges" ||
    field === "targets" ||
    field === "dependsOn" ||
    field === "supersededBy" ||
    field === "supersedes" ||
    field.endsWith("Id") ||
    field.endsWith("Ids") ||
    field.endsWith("By")
  );
}

function parseVocabularyErrors(): Record<string, { wireClass: string; status: number; retryable: boolean; remediation: string }> {
  const doc = readFileSync("static/refs/human-readable/frame-vocabulary.md", "utf8");
  const rows: Record<string, { wireClass: string; status: number; retryable: boolean; remediation: string }> = {};
  for (const line of doc.split("\n")) {
    const match = line.match(
      /^\| `(ER:[A-Z]+)` \| `([^`]+)` \| (\d+) \| ([^|]+) \| `([^`]+)`/,
    );
    if (!match) continue;
    rows[match[2]] = {
      wireClass: match[1],
      status: Number(match[3]),
      retryable: match[4].includes("yes"),
      remediation: match[5],
    };
  }
  return rows;
}

describe("referential integrity contract", () => {
  it("classifies every reference-shaped create field or explicitly waives it", () => {
    const missing: string[] = [];

    for (const entity of ENTITIES) {
      const classified = new Set((entity.references ?? []).map((ref) => ref.field));
      for (const field of Object.keys(shapeOf(entity.create))) {
        if (!isReferenceShaped(field) || NON_REFERENCE_FIELDS.has(field)) continue;
        if (!classified.has(field)) missing.push(`${entity.resource}.${field}`);
      }
    }

    expect(missing).toEqual([]);
  });

  it("keeps the code registry aligned with vocabulary section 12", () => {
    const vocabulary = parseVocabularyErrors();
    const registry = Object.fromEntries(
      Object.entries(ERROR_REGISTRY).map(([wireClass, row]) => [
        wireClass,
        {
          wireClass: row.code,
          status: row.status,
          retryable: row.retryable,
          remediation: row.remediation,
        },
      ]),
    );

    expect(registry).toEqual(vocabulary);
  });
});
