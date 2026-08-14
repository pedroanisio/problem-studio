// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 1 — triple-store HTTP surface (Apache Jena Fuseki).
//
//   POST /problems/:id/sync   → serialize the problem's RDF and (re)load it into
//                                its tenant Fuseki named graph (the read-only mirror).
//   POST /problems/:id/rdf/query
//                              → run a curated, server-owned query against that graph.
//   POST /sparql              → forbidden compatibility endpoint; Raw SPARQL is disabled
//                                for pooled tenants.
//
// Both are CONFIG-GATED: when FUSEKI_URL is unset the triple store is disabled
// and curated operations return 501 not_implemented (the SQL store + Turtle
// export still work). PALS's LAW: tenant input selects only a whitelisted query
// shape; no route forwards tenant-supplied SPARQL to the shared dataset.

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { Errors } from "../errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import {
  isEnabled,
  loadProblemGraph,
  problemGraphIri,
  queryProblemClaims,
  TripleStoreDisabledError,
} from "../../infrastructure/triplestore.js";
import { serializeProblem } from "./export.js";

const WRITE_ROLES = ["researcher", "admin"];
const READ_ROLES = ["viewer", "researcher", "admin"];

function registerPolicy(op: string, roles: string[]): void {
  POLICIES[op] = { schemes: [...APPLICATION_AUTH_SCHEMES], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const r = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return roles.some((x) => r.includes(x));
  };
}

/** Triple store unavailable → 503 (not_implemented in this error vocabulary). */
function requireEnabled(): void {
  if (!isEnabled()) {
    throw Errors.notImplemented("triple store is not configured (FUSEKI_URL unset)", { action: "escalate" });
  }
}

const SparqlBody = z.object({ query: z.string().min(1) }).strict();
const CuratedRdfQueryBody = z.object({ query: z.enum(["claims"]) }).strict();

async function syncProblem(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "SyncProblemRdf");
  requireEnabled();

  const id = (req.params as { problemId: string }).problemId;
  const tenantId = req.tenant!.tenantId;
  const turtle = await withRequestTenant(req, async () => serializeProblem(id));
  if (turtle == null) throw Errors.notFound({ resource: "Problem", id, path: "/problemId" });
  await loadProblemGraph(tenantId, id, turtle);
  reply.code(200);
  return { synced: true, graph: problemGraphIri(tenantId, id), bytes: Buffer.byteLength(turtle, "utf8") };
}

async function runSparql(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "RunSparql");

  const parsed = SparqlBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);
  return withRequestTenant(req, async () => {
    throw Errors.forbidden("Raw SPARQL is disabled for pooled tenants; use curated problem RDF query endpoints");
  });
}

async function runProblemRdfQuery(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "QueryProblemRdf");

  const parsed = CuratedRdfQueryBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);
  requireEnabled();
  const id = (req.params as { problemId: string }).problemId;
  const tenantId = req.tenant!.tenantId;
  return withRequestTenant(req, async () => {
    const results = await queryProblemClaims(tenantId, id);
    reply.code(200);
    return { query: parsed.data.query, graph: problemGraphIri(tenantId, id), results };
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  const obj = { type: "object", additionalProperties: true };
  paths["/problems/{problemId}/sync"] = {
    post: {
      operationId: "SyncProblemRdf",
      summary: "Mirror a problem's RDF into the triple store (FRAME Phase 1)",
      tags: ["rdf"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "Synced", content: { "application/json": { schema: obj } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
        "501": { description: "triple store not configured", content: problem },
      },
    },
  };
  paths["/sparql"] = {
    post: {
      operationId: "RunSparql",
      summary: "Reject raw SPARQL for pooled tenants",
      tags: ["rdf"],
      deprecated: true,
      requestBody: {
        required: true,
        content: { "application/json": { schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
      },
      responses: {
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "422": { description: "validation_failed", content: problem },
      },
    },
  };
  paths["/problems/{problemId}/rdf/query"] = {
    post: {
      operationId: "QueryProblemRdf",
      summary: "Run a curated tenant-scoped RDF query for a problem",
      tags: ["rdf"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: { query: { type: "string", enum: ["claims"] } },
              required: ["query"],
              additionalProperties: false,
            },
          },
        },
      },
      responses: {
        "200": { description: "Curated SPARQL results JSON", content: { "application/json": { schema: obj } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "422": { description: "validation_failed", content: problem },
        "501": { description: "triple store not configured", content: problem },
      },
    },
  };
}

export { TripleStoreDisabledError };

/** Register the triple-store HTTP routes + RBAC. */
export function registerTripleStoreRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicy("SyncProblemRdf", WRITE_ROLES);
  registerPolicy("RunSparql", READ_ROLES);
  registerPolicy("QueryProblemRdf", READ_ROLES);
  app.post("/problems/:problemId/sync", syncProblem);
  app.post("/sparql", runSparql);
  app.post("/problems/:problemId/rdf/query", runProblemRdfQuery);
  injectOpenApi();
}
