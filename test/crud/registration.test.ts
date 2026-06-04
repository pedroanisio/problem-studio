// Route + OpenAPI coverage: asserts the entire new_model surface is wired and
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
