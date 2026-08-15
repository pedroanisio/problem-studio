// Finding #6 of the drift-risk map: undeclared server fields are silently stripped.
//
// The published read schema is the create schema plus `serverReadFields`. The
// server returns the whole row. Every column outside that union is sent by the
// service, absent from the contract, and dropped without error by any generated
// consumer schema — they are non-strict, so an undeclared field is not a
// validation failure, it is a disappearance.
//
// The guards that existed pinned fields BY NAME (`spec-sync-acceptance`, the
// per-field SDK tests). They cover what someone thought to pin; they cannot
// cover the next field nobody thought of. This closes the class:
//
//   returned ⊆ declared ∪ declared-unpublished
//
// Ten fields were outside it when this was written — `tenantId` on all 46
// entities, the four Phase-0 dedup outputs on Claim and Fact, Work.externalId,
// the three Quotation resolution fields, and FrameSession.revalidatedAt.
import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import {
  type ReadContractEntity,
  type UnpublishedColumns,
  columnKey,
  readContractViolations,
} from "../_helpers/read-contract.js";

/**
 * Columns the service returns but does not publish. See `UnpublishedColumns`:
 * empty is the target state, because the alternative to declaring a returned
 * field is not returning it.
 */
const UNPUBLISHED_COLUMNS: UnpublishedColumns = {};

/**
 * Read-schema properties that are computed rather than stored. Without this the
 * reverse-direction rule would flag ADR-0022's derived agent counters as
 * promises no read can keep — which is exactly backwards.
 */
const DERIVED_PROPERTIES = [
  "totalAssertions",
  "confirmedAssertions",
  "refutedAssertions",
  "disputedAssertions",
  "trustScore",
] as const;

/**
 * The SERVED contract, not the static module: application modules inject their
 * schemas during route registration, so the document must be read after the app
 * is built — the same ordering `openapi-parity.test.ts` depends on. It goes
 * through the shared harness rather than a second `buildApp`, because auth.ts
 * snapshots its secret at module load and a private app in the same file would
 * leave the harness signing tokens the server no longer accepts.
 */
async function servedReadContract(): Promise<ReadContractEntity[]> {
  await getRouteHarness();
  const { openapi } = await import("../../src/generated/openapi.js");
  const { ENTITIES } = await import("../../src/application/crud/entities.js");

  const paths = (openapi.paths ?? {}) as Record<string, Record<string, unknown>>;
  const schemas = ((openapi as { components?: { schemas?: Record<string, unknown> } }).components?.schemas
    ?? {}) as Record<string, { properties?: Record<string, unknown> }>;

  const contract = ENTITIES.map((entity) => {
    const get = (paths[`/${entity.resource}/{id}`] as { get?: Record<string, any> } | undefined)?.get;
    const responseSchema = get?.responses?.["200"]?.content?.["application/json"]?.schema as
      | { $ref?: string; properties?: Record<string, unknown> }
      | undefined;
    const resolved = responseSchema?.$ref
      ? schemas[String(responseSchema.$ref).split("/").pop() as string]
      : responseSchema;
    return {
      name: entity.name,
      resource: entity.resource,
      columns: Object.keys(getTableColumns(entity.table)),
      declared: Object.keys(resolved?.properties ?? {}),
    } satisfies ReadContractEntity;
  });

  return contract;
}

describe("the read-contract rules bite", () => {
  const entity = (declared: string[]): ReadContractEntity[] => [
    { name: "Claim", resource: "claims", columns: ["id", "statement", "quarantined"], declared },
  ];

  it("passes when every returned column is declared", () => {
    expect(readContractViolations(entity(["id", "statement", "quarantined"]), {})).toEqual([]);
  });

  it("FLAGS THE REGRESSION: a returned column the contract never mentions", () => {
    const violations = readContractViolations(entity(["id", "statement"]), {});
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('returns "quarantined"');
    expect(violations[0]).toContain("drops the field silently");
  });

  it("accepts a returned column that is declared unpublished with a reason", () => {
    expect(
      readContractViolations(entity(["id", "statement"]), {
        "Claim.quarantined":
          "Internal bookkeeping a consumer must not branch on; it is recomputed every sweep and would "
          + "read as a stable fact when it is not.",
      }),
    ).toEqual([]);
  });

  it("flags a contract promising a field no read can produce", () => {
    const violations = readContractViolations(entity(["id", "statement", "quarantined", "ghost"]), {});
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("promises something no read can produce");
  });

  it("allows a declared property that is a known derived field", () => {
    expect(
      readContractViolations(
        [{ name: "Agent", resource: "agents", columns: ["id"], declared: ["id", "trustScore"] }],
        {},
        ["trustScore"],
      ),
    ).toEqual([]);
  });

  it("flags a stale exemption for a column the schema now declares", () => {
    const violations = readContractViolations(entity(["id", "statement", "quarantined"]), {
      "Claim.quarantined": "A reason long enough to pass the substance floor but no longer describing reality.",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("the read schema now declares it");
  });

  it("flags a stale exemption for a column that no longer exists", () => {
    const violations = readContractViolations(entity(["id", "statement", "quarantined"]), {
      "Claim.gone": "A reason long enough to pass the substance floor but naming a column that is not there.",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("no entity returns such a column");
  });

  it("flags an exemption rationale too thin to be a decision", () => {
    const violations = readContractViolations(entity(["id", "statement"]), { "Claim.quarantined": "internal" });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("must stay outside the published contract");
  });

  it("builds the exemption key the guard reads", () => {
    expect(columnKey("Claim", "quarantined")).toBe("Claim.quarantined");
  });
});

describe("the served contract admits everything the service sends", () => {
  it("declares every column a read returns", async () => {
    const contract = await servedReadContract();
    expect(readContractViolations(contract, UNPUBLISHED_COLUMNS, [...DERIVED_PROPERTIES])).toEqual([]);
  });

  it("has entities and schemas to check", async () => {
    // A rule over a discovered set fails open when the set empties: if the
    // response schema stops resolving, `declared` becomes [] for every entity
    // and the check above would pass vacuously.
    const contract = await servedReadContract();
    expect(contract.length).toBeGreaterThanOrEqual(40);
    for (const entity of contract) {
      expect(entity.declared.length, `${entity.name} read schema must resolve`).toBeGreaterThan(1);
      expect(entity.columns.length, `${entity.name} must have columns`).toBeGreaterThan(1);
    }
  });

  it("declares the ten fields that were being stripped", async () => {
    // Named explicitly, because a class-closing rule passes just as happily
    // when the class is empty for the wrong reason.
    const contract = await servedReadContract();
    const declares = (name: string, property: string) =>
      contract.find((e) => e.name === name)?.declared.includes(property) ?? false;

    for (const entity of contract) {
      if (!entity.columns.includes("tenantId")) continue;
      expect(entity.declared, `${entity.name} must declare tenantId`).toContain("tenantId");
    }
    for (const name of ["Claim", "Fact"]) {
      for (const field of ["canonicalForm", "canonicalHashValue", "deduplicationConfidence", "deduplicatedAt"]) {
        expect(declares(name, field), `${name}.${field}`).toBe(true);
      }
    }
    expect(declares("Work", "externalId")).toBe(true);
    for (const field of ["resolvedAt", "resolvedMatch", "resolvedDigest"]) {
      expect(declares("Quotation", field), `Quotation.${field}`).toBe(true);
    }
    expect(declares("FrameSession", "revalidatedAt")).toBe(true);
  });
});

describe("the premise the static rule rests on", () => {
  it("a real read returns exactly the row's non-null columns, and nothing else", async () => {
    // The rule above assumes `returned == non-null drizzle columns`. That
    // assumption is what makes a static check sound for all 46 entities, so it
    // is verified against a live request rather than asserted.
    const { app, signTestJwt } = await getRouteHarness();
    const headers = { authorization: `Bearer ${await signTestJwt()}` };

    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers,
      payload: { title: "read-contract premise", domain: "math", target: "proof" },
    });
    expect(created.statusCode, created.body).toBe(201);
    const read = await app.inject({ method: "GET", url: `/problems/${created.json().id}`, headers });
    expect(read.statusCode, read.body).toBe(200);

    const { ENTITIES } = await import("../../src/application/crud/entities.js");
    const problem = ENTITIES.find((e) => e.name === "Problem");
    const columns = new Set(Object.keys(getTableColumns(problem!.table)));
    const returned = Object.keys(read.json());

    expect(returned.filter((k) => !columns.has(k)), "a read must not invent keys").toEqual([]);
    expect(returned, "and tenantId is one of them — the field this finding was about").toContain("tenantId");
  });
});
