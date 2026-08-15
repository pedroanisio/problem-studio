// Coupling #9 of the drift-risk map: route response shapes vs declared schemas.
//
// `openapi-parity.test.ts` proves the two surfaces contain the same PATHS AND
// METHODS. It has never compared a shape, and the 25 modules that hand-write an
// OpenAPI entry beside a hand-written handler are a manual mirror: two
// descriptions of one response, agreeing only by attention.
//
// They had drifted in twelve places. Six operations declared a 200 with no
// schema, so the entire admin fleet surface generated as `unknown`. Two list
// envelopes declared `next_cursor` — REQUIRED — while every handler returns
// `nextCursor`, which means a strict consumer rejected every page and a lenient
// one silently lost pagination. Four returned fields nobody had declared.
//
// This issues the requests and holds the answers against the contract. The CRUD
// half is covered statically by `read-contract-completeness.test.ts` (ADR-0032);
// this is the non-CRUD half, where no schema is derived from anything.
import { describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import {
  type DeclaredResponse,
  type ProbedResponse,
  type SchemaBook,
  type SchemaNode,
  responseShapeViolations,
  schemaMismatches,
} from "../_helpers/response-shape.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

/**
 * Operations this guard cannot reach with the harness fixtures, each with the
 * reason. Reachability is the whole value here — an operation that drops off
 * this guard's radar goes back to being checked by attention — so the list is
 * checked in both directions and every entry has to say why.
 */
const UNREACHABLE: Readonly<Record<string, string>> = {
  "/errors/{error_class}": "The path parameter is an error-class name, not an id — enumerating it would restate the error registry, which doc-status-code-drift.test.ts already checks against the same source.",
  "/problems/{problemId}/validate": "Answers 501 by design until the SHACL validator is wired; there is no 200 shape to hold it to yet.",
  "/auth/me": "Identity-bound and bearer-only (ADR-0018 §3): the harness token names a tenant, not a registered user, so this correctly answers 401.",
  "/tenant/model-configs": "Same identity-bound surface as /auth/me — a token without a user row cannot read a user's own configuration.",
  "/tenant/api-keys": "Same identity-bound surface as /auth/me: an x-api-key names a tenant, not a person, so a credential may not manage the credential set it belongs to (ADR-0018 §3). The harness token has no user row behind it.",
};

const METHODS = ["get", "put", "post", "delete", "patch"] as const;

interface Probe {
  operation: string;
  status: number;
  violations: string[];
}

/** Substitute path parameters from rows the harness already seeded. */
function fillPath(template: string, ids: Record<string, string>): string | null {
  let url = template;
  for (const [name, value] of Object.entries(ids)) url = url.replaceAll(`{${name}}`, value);
  return url.includes("{") ? null : url;
}

async function probeNonCrudReads(): Promise<{ probes: Probe[]; skipped: string[] }> {
  const { app, pool, signTestJwt } = await getRouteHarness();
  // ops_admin because the control-plane surface is the half that had no schemas
  // at all; a researcher token would 403 past exactly the operations that drifted.
  const headers = {
    authorization: `Bearer ${await signTestJwt({ role: "ops_admin", roles: ["ops_admin", "admin", "researcher"] })}`,
  };
  const { openapi } = await import("../../src/generated/openapi.js");
  const { ENTITIES } = await import("../../src/application/crud/entities.js");

  const crud = new Set<string>();
  for (const entity of ENTITIES) {
    crud.add(`/${entity.resource}`);
    crud.add(`/${entity.resource}/{id}`);
  }

  const firstId = async (table: string): Promise<string | undefined> => {
    try {
      const result = await pool.query(`SELECT id FROM "${table}" LIMIT 1`);
      return result.rows[0]?.id as string | undefined;
    } catch {
      return undefined;
    }
  };
  const problemId = String(await firstId("problems"));
  const sessionId = String(await firstId("frame_sessions"));
  const tenantId = String((await firstId("tenants")) ?? "test-tenant");

  const paths = (openapi.paths ?? {}) as Record<string, Record<string, any>>;
  const book = (((openapi as { components?: { schemas?: SchemaBook } }).components?.schemas
    ?? {}) as SchemaBook);

  const probes: Probe[] = [];
  const skipped: string[] = [];
  for (const [template, item] of Object.entries(paths)) {
    if (crud.has(template) || item.get === undefined) continue;
    if (UNREACHABLE[template] !== undefined) {
      skipped.push(template);
      continue;
    }
    // `{id}` means different things per surface; each substitution is a real row
    // the harness seeded, so a 404 here is a fixture problem, not a spec one.
    const url = fillPath(template, {
      problemId,
      id: template.startsWith("/admin/") ? tenantId : template.includes("frame-sessions") ? sessionId : problemId,
      claimId: problemId,
    });
    if (url === null) {
      skipped.push(template);
      continue;
    }

    __resetRateLimit();
    const response = await app.inject({ method: "GET", url, headers });
    if (response.statusCode !== 200) {
      probes.push({ operation: template, status: response.statusCode, violations: [] });
      continue;
    }

    const contentType = String(response.headers["content-type"] ?? "");
    let body: unknown;
    if (contentType.startsWith("application/json")) body = response.json();

    const declaredResponse = item.get.responses?.["200"];
    const content = (declaredResponse?.content ?? {}) as Record<string, { schema?: SchemaNode }>;
    const declared: DeclaredResponse | undefined =
      declaredResponse === undefined
        ? undefined
        : { contentTypes: Object.keys(content), jsonSchema: content["application/json"]?.schema };

    const probed: ProbedResponse = { operation: template, status: 200, contentType, body };
    probes.push({ operation: template, status: 200, violations: responseShapeViolations(probed, declared, book) });
  }
  return { probes, skipped };
}

describe("the response-shape rules bite", () => {
  const book: SchemaBook = { Thing: { type: "object", properties: { id: { type: "string" } } } };
  const json = (body: unknown, contentType = "application/json"): ProbedResponse => ({
    operation: "/x",
    status: 200,
    contentType,
    body,
  });

  it("passes a body the schema declares", () => {
    const declared = { contentTypes: ["application/json"], jsonSchema: { $ref: "#/components/schemas/Thing" } };
    expect(responseShapeViolations(json({ id: "a" }), declared, book)).toEqual([]);
  });

  it("FLAGS THE REGRESSION: a returned field the schema never declares", () => {
    const declared = { contentTypes: ["application/json"], jsonSchema: { $ref: "#/components/schemas/Thing" } };
    const violations = responseShapeViolations(json({ id: "a", tenantId: "t" }), declared, book);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("$.tenantId is returned but the schema does not declare it");
  });

  it("FLAGS THE OTHER REGRESSION: a required property the response never sends", () => {
    // `next_cursor` was declared required while every handler returned
    // `nextCursor` — a strict consumer rejected every page.
    const declared = {
      contentTypes: ["application/json"],
      jsonSchema: {
        type: "object",
        properties: { items: { type: "array" }, next_cursor: { type: "string" } },
        required: ["items", "next_cursor"],
      } as SchemaNode,
    };
    const violations = responseShapeViolations(json({ items: [], nextCursor: null }), declared, book);
    expect(violations).toHaveLength(2);
    expect(violations.join("\n")).toContain("$.next_cursor is declared required but the response omits it");
    expect(violations.join("\n")).toContain("$.nextCursor is returned but the schema does not declare it");
  });

  it("flags a 200 that returns JSON with no declared schema", () => {
    const violations = responseShapeViolations(json({ a: 1 }), { contentTypes: [] }, book);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("types this operation as `unknown`");
  });

  it("flags a declared media type the route does not serve", () => {
    const violations = responseShapeViolations(
      json(undefined, "text/turtle; charset=utf-8"),
      { contentTypes: ["application/json"] },
      book,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('served "text/turtle"');
  });

  it("accepts a non-JSON body whose media type IS declared", () => {
    // /problems/{problemId}/export is RDF/Turtle and says so.
    expect(
      responseShapeViolations(json(undefined, "text/turtle; charset=utf-8"), { contentTypes: ["text/turtle"] }, book),
    ).toEqual([]);
  });

  it("treats a schema with no properties as open, not as forbidding everything", () => {
    // Getting this wrong would flag every free-form object in the document and
    // the guard would be exempted into meaninglessness.
    expect(schemaMismatches({ anything: 1 }, { type: "object" }, {})).toEqual([]);
  });

  it("validates a dynamic-key map through additionalProperties", () => {
    // /frame/vocabulary's enum table and /problems/{id}/dossier's collections
    // are maps whose keys cannot be enumerated in a schema.
    const map: SchemaNode = { type: "object", additionalProperties: { type: "object", properties: { n: { type: "integer" } } } };
    expect(schemaMismatches({ a: { n: 1 }, b: { n: 2 } }, map, {})).toEqual([]);
    expect(schemaMismatches({ a: { n: 1, extra: true } }, map, {})).toEqual([
      "$.a.extra is returned but the schema does not declare it",
    ]);
  });

  it("descends into arrays and nested objects", () => {
    const nested: SchemaNode = {
      type: "object",
      properties: { rules: { type: "array", items: { type: "object", properties: { id: { type: "string" } } } } },
    };
    expect(schemaMismatches({ rules: [{ id: "C2", extra: 1 }] }, nested, {})).toEqual([
      "$.rules[0].extra is returned but the schema does not declare it",
    ]);
  });

  it("reports an answer the spec has no response entry for", () => {
    expect(responseShapeViolations(json({}), undefined, book)[0]).toContain("declares no such response");
  });
});

describe("every reachable non-CRUD read matches its published schema", () => {
  it("returns exactly what the contract says it returns", async () => {
    const { probes } = await probeNonCrudReads();
    expect(probes.flatMap((probe) => probe.violations)).toEqual([]);
  });

  it("actually reached the surface it claims to guard", async () => {
    // A probe-based rule fails open when the probes stop landing: every 403 or
    // 404 is an operation silently dropping out of the guard.
    const { probes } = await probeNonCrudReads();
    const answered = probes.filter((probe) => probe.status === 200);
    expect(answered.length, "non-CRUD GETs validated against their schema").toBeGreaterThanOrEqual(25);
    const unanswered = probes.filter((probe) => probe.status !== 200).map((p) => `${p.status} ${p.operation}`);
    expect(unanswered, "an operation that stops answering 200 stops being guarded").toEqual([]);
  });

  it("carries no stale unreachable exemption", async () => {
    const { skipped } = await probeNonCrudReads();
    const declared = Object.keys(UNREACHABLE).sort();
    // `{error_class}` is skipped for having an unfillable parameter, so it lands
    // in `skipped` either way; the assertion is that nothing else lingers.
    expect(declared.filter((operation) => !skipped.includes(operation))).toEqual([]);
    for (const [operation, reason] of Object.entries(UNREACHABLE)) {
      expect(reason.length, `${operation}: say why this cannot be probed`).toBeGreaterThanOrEqual(60);
    }
  });
});

describe("the served document is structurally addressable", () => {
  // Coupling #8: path/method parity is already bidirectional and self-checked.
  // These are the structural invariants it does not assert — each one is a
  // silent break in a GENERATED client rather than in this service.
  it("gives every operation a unique operationId", async () => {
    await getRouteHarness();
    const { openapi } = await import("../../src/generated/openapi.js");
    const seen = new Map<string, string[]>();
    const missing: string[] = [];
    for (const [template, item] of Object.entries((openapi.paths ?? {}) as Record<string, Record<string, any>>)) {
      for (const method of METHODS) {
        const operation = item[method];
        if (operation === undefined) continue;
        const id = operation.operationId as string | undefined;
        if (id === undefined) {
          missing.push(`${method.toUpperCase()} ${template}`);
          continue;
        }
        seen.set(id, [...(seen.get(id) ?? []), `${method.toUpperCase()} ${template}`]);
      }
    }
    expect(missing, "an operation with no operationId has no name in any generated client").toEqual([]);
    const duplicates = [...seen.entries()].filter(([, where]) => where.length > 1);
    expect(
      duplicates.map(([id, where]) => `${id}: ${where.join(" / ")}`),
      "a duplicate operationId silently collapses two operations into one client method",
    ).toEqual([]);
    expect(seen.size).toBeGreaterThan(200);
  });

  it("declares every path parameter it uses, and uses every one it declares", async () => {
    await getRouteHarness();
    const { openapi } = await import("../../src/generated/openapi.js");
    const problems: string[] = [];
    for (const [template, item] of Object.entries((openapi.paths ?? {}) as Record<string, Record<string, any>>)) {
      const shared = ((item.parameters ?? []) as Array<{ in?: string; name?: string }>)
        .filter((parameter) => parameter.in === "path")
        .map((parameter) => String(parameter.name));
      const inTemplate = [...template.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
      for (const method of METHODS) {
        const operation = item[method];
        if (operation === undefined) continue;
        const declared = new Set([
          ...shared,
          ...((operation.parameters ?? []) as Array<{ in?: string; name?: string }>)
            .filter((parameter) => parameter.in === "path")
            .map((parameter) => String(parameter.name)),
        ]);
        const where = `${method.toUpperCase()} ${template}`;
        for (const name of inTemplate) {
          if (!declared.has(name)) problems.push(`${where}: {${name}} is in the path and declared nowhere`);
        }
        for (const name of declared) {
          if (!inTemplate.includes(name)) problems.push(`${where}: declares path parameter "${name}" that the path does not contain`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
