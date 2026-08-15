// Route + OpenAPI coverage: asserts the entire frame_core surface is wired and
// reflected in the served document. Deterministic, no DB (registration binds
// handlers and mutates the OpenAPI/RBAC objects without touching Postgres).
import Fastify from "fastify";
import { describe, expect, it } from "vitest";

import { openapi } from "../../src/generated/openapi.js";
import { POLICIES, ROLE_PREDICATES } from "../../src/generated/middleware/rbac.js";
import { ENTITIES } from "../../src/application/crud/entities.js";
import { CRUD_RESOURCES, registerCrudRoutes } from "../../src/application/crud/register.js";

async function collectRoutes(): Promise<Set<string>> {
  const routes = new Set<string>();
  const app = Fastify();
  app.addHook("onRoute", (r) => routes.add(`${r.method} ${r.url}`));
  registerCrudRoutes(app);
  await app.ready();
  await app.close();
  return routes;
}

describe("CRUD route registration", () => {
  it("registers POST/GET-list/GET/PATCH/DELETE for every entity", async () => {
    const routes = await collectRoutes();
    for (const e of ENTITIES) {
      const base = `/${e.resource}`;
      expect(routes.has(`POST ${base}`), `POST ${base}`).toBe(true);
      expect(routes.has(`GET ${base}`), `GET ${base}`).toBe(true);
      expect(routes.has(`GET ${base}/:id`), `GET ${base}/:id`).toBe(true);
      expect(routes.has(`PATCH ${base}/:id`), `PATCH ${base}/:id`).toBe(true);
      expect(routes.has(`DELETE ${base}/:id`), `DELETE ${base}/:id`).toBe(true);
    }
  });

  it("does not collide with the kept-alongside spec resource paths", () => {
    // /sources, /studios, /questions remain spec-owned and are NOT CRUD resources.
    expect(CRUD_RESOURCES).not.toContain("sources");
    expect(CRUD_RESOURCES).not.toContain("studios");
    expect(CRUD_RESOURCES).not.toContain("questions");
  });
});

describe("RBAC policy registration", () => {
  it("gates every CRUD operation with a scheme policy and a role predicate", () => {
    registerCrudRoutes(Fastify()); // ensure policies are populated
    for (const e of ENTITIES) {
      for (const verb of ["Create", "List", "Get", "Update", "Delete"]) {
        const op = `${verb}${e.name}`;
        expect(POLICIES[op], op).toBeDefined();
        expect(ROLE_PREDICATES[op], op).toBeTypeOf("function");
      }
    }
  });

  it("denies writers without researcher|admin, allows admin", () => {
    registerCrudRoutes(Fastify());
    const pred = ROLE_PREDICATES["CreateAgent"];
    expect(pred({ subject: { roles: ["viewer"] } })).toBe(false);
    expect(pred({ subject: { roles: ["admin"] } })).toBe(true);
    const readPred = ROLE_PREDICATES["GetAgent"];
    expect(readPred({ subject: { roles: ["viewer"] } })).toBe(true);
  });
});

describe("OpenAPI document reflects the new tables", () => {
  it("has a path entry for every CRUD resource and verb", () => {
    registerCrudRoutes(Fastify());
    const paths = openapi.paths as Record<string, any>;
    for (const e of ENTITIES) {
      const base = `/${e.resource}`;
      expect(paths[base]?.post, `${base} post`).toBeDefined();
      expect(paths[base]?.get, `${base} get(list)`).toBeDefined();
      expect(paths[`${base}/{id}`]?.get, `${base}/{id} get`).toBeDefined();
      expect(paths[`${base}/{id}`]?.patch, `${base}/{id} patch`).toBeDefined();
      expect(paths[`${base}/{id}`]?.delete, `${base}/{id} delete`).toBeDefined();
    }
  });
});

describe("OpenAPI component schemas are fully specified (no empty stubs)", () => {
  it("every entity exposes read/Create/Update schemas with real properties", () => {
    registerCrudRoutes(Fastify());
    const schemas = (openapi as any).components.schemas;
    for (const e of ENTITIES) {
      const read = schemas[e.name];
      const create = schemas[`${e.name}Create`];
      const update = schemas[`${e.name}Update`];
      expect(read, e.name).toBeDefined();
      expect(create, `${e.name}Create`).toBeDefined();
      expect(update, `${e.name}Update`).toBeDefined();
      // Read shape carries id + the domain fields — never an empty object.
      expect(Object.keys(read.properties ?? {}).length, `${e.name} read props`).toBeGreaterThan(1);
      expect(Object.keys(create.properties ?? {}).length, `${e.name} create props`).toBeGreaterThan(0);
      expect(read.properties.id, `${e.name}.id`).toBeDefined();
    }
  });

  it("a representative entity (Agent) surfaces its real fields and closed enums", () => {
    registerCrudRoutes(Fastify());
    const agent = (openapi as any).components.schemas.Agent;
    expect(Object.keys(agent.properties)).toEqual(
      expect.arrayContaining(["id", "type", "name", "status", "email", "createdAt", "version"]),
    );
    // pgEnum surfaced as a closed JSON-Schema enum, not a bare string.
    expect(agent.properties.type.enum).toEqual(["human", "ai_model", "tool", "system"]);
  });

  it("annotates Agent PII fields in read/create/update schemas", () => {
    registerCrudRoutes(Fastify());
    const schemas = (openapi as any).components.schemas;
    for (const schemaName of ["Agent", "AgentCreate", "AgentUpdate"]) {
      for (const field of ["email", "organization", "credentials", "notes"]) {
        expect(schemas[schemaName].properties[field]?.["x-pii"], `${schemaName}.${field}`).toBe(true);
      }
    }
  });

  it("Claim READ schema does not require falsifier while ClaimCreate does (ADR-0014 migration honesty)", () => {
    // ADR-0014: pre-5.0.0 DB rows keep their NULL falsifiers (only NEW
    // admissions are gated) and the serializer drops nulls — so a GET
    // response may legitimately omit the field. A read schema that requires
    // it would make the server violate its own published contract on every
    // legacy row.
    registerCrudRoutes(Fastify());
    const schemas = (openapi as any).components.schemas;
    expect(schemas.ClaimCreate.required).toContain("falsifier");
    expect(schemas.Claim.required).not.toContain("falsifier");
    expect(schemas.Claim.properties.falsifier).toBeDefined();
  });

  it("declares the server-managed read fields the VISION features depend on", () => {
    // ADR-0013/0014: quarantine, dirty propagation, evidence voiding, and
    // conflict resolution are all SERVER-SET — absent from Create schemas by
    // design. But a read schema with additionalProperties:false that omits
    // them makes the published contract deny fields the server actually
    // returns, and schema-faithful consumers (the generated SDK) strip them:
    // a typed client could never see quarantine. Declared, never required.
    registerCrudRoutes(Fastify());
    const schemas = (openapi as any).components.schemas;
    const cases: Array<[string, string[]]> = [
      ["Claim", ["dirty", "dirtiedAt", "quarantined"]],
      ["Evidence", ["voidedAt"]],
      ["ClaimRelationship", ["conflictResolution", "conflictResolvedAt"]],
    ];
    for (const [name, fields] of cases) {
      for (const field of fields) {
        expect(schemas[name].properties[field], `${name}.${field}`).toBeDefined();
        expect(schemas[name].required, `${name}.${field} must stay optional`).not.toContain(field);
        expect(schemas[`${name}Create`].properties[field], `${name}Create.${field} must stay server-set`).toBeUndefined();
      }
    }
  });

  it("the acting session is declared on BOTH write and read schemas (ADR-0021 frameSessionId)", () => {
    // INVERTED by ADR-0021 (S4). frameSessionId used to be transient — accepted
    // for gating, then stripped before storage — so a read schema declaring it
    // would have advertised a shape the server could not produce. It is now
    // PERSISTED, so the opposite holds: a read schema that omits it hides the
    // provenance the column exists to record (which session leaned on what).
    //
    // It stays OPTIONAL in the read schema: `contradicts` edges carry no
    // session by design, and rows written before the requirement have none.
    registerCrudRoutes(Fastify());
    const schemas = (openapi as any).components.schemas;
    for (const name of ["JustificationSet", "ClaimRelationship"]) {
      expect(schemas[`${name}Create`].properties.frameSessionId, `${name}Create keeps it`).toBeDefined();
      expect(schemas[name].properties.frameSessionId, `${name} read schema must carry it`).toBeDefined();
      expect(schemas[name].required ?? []).not.toContain("frameSessionId");
    }
  });

  it("lifecycle-audited entities declare the audit control fields on UPDATE only", () => {
    // The factory peels changedByAgentId/changeReason off the PATCH body
    // before strict validation and REQUIRES changedByAgentId for any state
    // transition ("provenance is never inferred"). A published Update schema
    // that omits them makes a legal transition unwritable for spec-faithful
    // typed consumers — the frame-sdk typechecker proved it.
    registerCrudRoutes(Fastify());
    const schemas = (openapi as any).components.schemas;
    for (const entity of ENTITIES.filter((e) => e.lifecycleAudit)) {
      const update = schemas[`${entity.name}Update`];
      expect(update.properties.changedByAgentId, `${entity.name}Update.changedByAgentId`).toBeDefined();
      expect(update.properties.changeReason, `${entity.name}Update.changeReason`).toBeDefined();
      expect(schemas[entity.name].properties.changedByAgentId, "never on read").toBeUndefined();
      expect(schemas[`${entity.name}Create`].properties.changedByAgentId, "never on create").toBeUndefined();
    }
    expect(ENTITIES.some((e) => e.lifecycleAudit), "the rule must cover at least Claim").toBe(true);
  });

  it("data-plane ops never declare NARROWER security than the server enforces", () => {
    // Field report (2026-08-14, frame-front): GET /problems/{problemId}/claims
    // declared bearerAuth-only while the server answers 200 to an x-api-key —
    // the declaration was stale, and every downstream generator consumes the
    // declaration. Rule: outside /admin/*, an operation either inherits the
    // root security (bearer + api-key) or declares BOTH; /admin/* control
    // plane stays bearer-only (API keys must not drive tenant administration).
    registerCrudRoutes(Fastify());
    const paths = (openapi as any).paths as Record<string, Record<string, any>>;
    const offenders: string[] = [];
    const adminNotBearerOnly: string[] = [];
    for (const [path, ops] of Object.entries(paths)) {
      for (const [method, op] of Object.entries(ops)) {
        if (typeof op !== "object" || op === null || !("responses" in op)) continue;
        const security = (op as { security?: Array<Record<string, unknown>> }).security;
        const schemes = (security ?? []).flatMap((s) => Object.keys(s));
        if (path.startsWith("/admin/")) {
          if (security && (!schemes.includes("bearerAuth") || schemes.includes("apiKeyAuth"))) {
            adminNotBearerOnly.push(`${method.toUpperCase()} ${path}`);
          }
        } else if (security && !schemes.includes("apiKeyAuth")) {
          offenders.push(`${method.toUpperCase()} ${path}`);
        }
      }
    }
    expect(offenders, "data-plane ops declaring bearer-only").toEqual([]);
    expect(adminNotBearerOnly, "admin ops must stay bearer-only").toEqual([]);
  });

  it("does not advertise the removed claim-transition endpoints (no phantom surface)", () => {
    registerCrudRoutes(Fastify());
    const paths = (openapi as any).paths;
    for (const p of [
      "/claims/{id}/submit",
      "/claims/{id}/verify",
      "/claims/{id}/contest",
      "/claims/{id}/refute",
      "/claims/{id}/supersede",
      "/claims/{id}/retract",
    ]) {
      expect(paths[p], p).toBeUndefined();
    }
  });
});
