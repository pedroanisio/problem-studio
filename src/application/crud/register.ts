// HUMAN-OWNED (src/application extension zone).
// Wires the uniform new_model CRUD surface into the app:
//   1. Registers POST/GET(list)/GET(:id)/PATCH/DELETE for every entity.
//   2. Registers RBAC policies for each generated operation (writers require
//      researcher|admin; readers also admit viewer) — without this, authorize()
//      treats unknown operations as ungated (rbac.ts) and the endpoints would
//      skip role enforcement.
//   3. Injects the endpoints into the served OpenAPI document so /openapi.json,
//      /docs, and /redoc reflect the new tables.
//
// Called from buildApp() AFTER registerRoutes() (see buildApp.ts).

import type { FastifyInstance } from "fastify";

import { openapi } from "../../generated/openapi.js";
import { POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { ENTITIES, type EntityDef } from "./entities.js";
import { makeCrudHandlers } from "./factory.js";

const WRITE_ROLES = ["researcher", "admin"];
const READ_ROLES = ["viewer", "researcher", "admin"];

function rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

function registerPolicies(op: string, roles: string[]): void {
  POLICIES[op] = { schemes: ["bearerAuth"], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => rolesInclude(ctx, roles);
}

const errorRefs = (...classes: Array<[string, string]>) =>
  Object.fromEntries(
    classes.map(([code, title]) => [
      code,
      {
        description: title,
        content: {
          "application/problem+json": {
            schema: { $ref: "#/components/schemas/ProblemDetails" },
          },
        },
      },
    ]),
  );

const writeErrors = errorRefs(
  ["401", "unauthorized"],
  ["403", "forbidden"],
  ["409", "idempotency_conflict"],
  ["422", "validation_failed"],
);
const readErrors = errorRefs(["401", "unauthorized"], ["403", "forbidden"]);
const objectSchema = { type: "object", additionalProperties: true };

function injectOpenApi(entity: EntityDef): void {
  const paths = openapi.paths as Record<string, unknown>;
  const base = `/${entity.resource}`;
  const idParam = [{ name: "id", in: "path", required: true, schema: { type: "string" } }];
  paths[base] = {
    post: {
      operationId: `Create${entity.name}`,
      summary: `Create ${entity.name} (new_model CRUD)`,
      tags: ["new_model"],
      requestBody: { required: true, content: { "application/json": { schema: objectSchema } } },
      responses: {
        "201": { description: "Created", content: { "application/json": { schema: objectSchema } } },
        ...writeErrors,
      },
    },
    get: {
      operationId: `List${entity.name}`,
      summary: `List ${entity.name} (new_model CRUD)`,
      tags: ["new_model"],
      parameters: [
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 } },
        { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } },
      ],
      responses: {
        "200": {
          description: "Success",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  items: { type: "array", items: objectSchema },
                  nextCursor: { type: ["string", "null"] },
                },
                required: ["items"],
              },
            },
          },
        },
        ...readErrors,
      },
    },
  };
  paths[`${base}/{id}`] = {
    get: {
      operationId: `Get${entity.name}`,
      summary: `Get ${entity.name} (new_model CRUD)`,
      tags: ["new_model"],
      parameters: idParam,
      responses: {
        "200": { description: "Success", content: { "application/json": { schema: objectSchema } } },
        ...errorRefs(["401", "unauthorized"], ["403", "forbidden"], ["404", "not_found"]),
      },
    },
    patch: {
      operationId: `Update${entity.name}`,
      summary: `Update ${entity.name} (new_model CRUD)`,
      tags: ["new_model"],
      parameters: idParam,
      requestBody: { required: true, content: { "application/json": { schema: objectSchema } } },
      responses: {
        "200": { description: "Updated", content: { "application/json": { schema: objectSchema } } },
        ...errorRefs(
          ["401", "unauthorized"],
          ["403", "forbidden"],
          ["404", "not_found"],
          ["422", "validation_failed"],
        ),
      },
    },
    delete: {
      operationId: `Delete${entity.name}`,
      summary: `Delete ${entity.name} (new_model CRUD)`,
      tags: ["new_model"],
      parameters: idParam,
      responses: {
        "204": { description: "Deleted" },
        ...errorRefs(["401", "unauthorized"], ["403", "forbidden"], ["404", "not_found"]),
      },
    },
  };
}

/** Register full CRUD for every new_model entity. Idempotent per app instance. */
export function registerCrudRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  for (const entity of ENTITIES) {
    const h = makeCrudHandlers(entity);
    const base = `/${entity.resource}`;

    registerPolicies(`Create${entity.name}`, WRITE_ROLES);
    registerPolicies(`List${entity.name}`, READ_ROLES);
    registerPolicies(`Get${entity.name}`, READ_ROLES);
    registerPolicies(`Update${entity.name}`, WRITE_ROLES);
    registerPolicies(`Delete${entity.name}`, WRITE_ROLES);

    app.post(base, h.create);
    app.get(base, h.list);
    app.get(`${base}/:id`, h.get);
    app.patch(`${base}/:id`, h.update);
    app.delete(`${base}/:id`, h.remove);

    injectOpenApi(entity);
  }
}

/** Resource paths owned by the CRUD layer — used to assert no route collisions. */
export const CRUD_RESOURCES = ENTITIES.map((e) => e.resource);
