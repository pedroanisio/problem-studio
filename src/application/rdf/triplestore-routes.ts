// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 1 — triple-store HTTP surface (Apache Jena Fuseki).
//
//   POST /problems/:id/sync   → serialize the problem's RDF and (re)load it into
//                                its Fuseki named graph (the read-only mirror).
//   POST /sparql              → run a SPARQL 1.1 query against the dataset
//                                (product-definition Appendix B).
//
// Both are CONFIG-GATED: when FUSEKI_URL is unset the triple store is disabled
// and these return 501 not_implemented (the SQL store + Turtle export still
// work). PALS's LAW: the request body (incl. the SPARQL string) is validated
// before use; results are a deterministic function of the loaded triples.

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { Errors } from "../errors/factories.js";
import { authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import {
  isEnabled,
  loadProblemGraph,
  problemGraphIri,
  sparqlQuery,
  TripleStoreDisabledError,
} from "../../infrastructure/triplestore.js";
import { serializeProblem } from "./export.js";

const WRITE_ROLES = ["researcher", "admin"];
const READ_ROLES = ["viewer", "researcher", "admin"];

function registerPolicy(op: string, roles: string[]): void {
  POLICIES[op] = { schemes: ["bearerAuth"], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const r = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return roles.some((x) => r.includes(x));
  };
}

/** Triple store unavailable → 503 (not_implemented in this error vocabulary). */
function requireEnabled(): void {
  if (!isEnabled()) {
    throw Errors.notImplemented("triple store is not configured (FUSEKI_URL unset)");
  }
}

const SparqlBody = z.object({ query: z.string().min(1) }).strict();

async function syncProblem(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "SyncProblemRdf");
  requireEnabled();

  const id = (req.params as { problemId: string }).problemId;
  const turtle = await withRequestTenant(req, async () => serializeProblem(id));
  if (turtle == null) throw Errors.notFound("problem not found");
  await loadProblemGraph(id, turtle);
  reply.code(200);
  return { synced: true, graph: problemGraphIri(id), bytes: Buffer.byteLength(turtle, "utf8") };
}

async function runSparql(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "RunSparql");

  const parsed = SparqlBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);
  requireEnabled();
  return withRequestTenant(req, async () => {
    const results = await sparqlQuery(parsed.data.query);
    reply.code(200);
    return results;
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
      summary: "Run a SPARQL 1.1 query against the RDF mirror (FRAME Phase 1)",
      tags: ["rdf"],
      requestBody: {
        required: true,
        content: { "application/json": { schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
      },
      responses: {
        "200": { description: "SPARQL results JSON", content: { "application/json": { schema: obj } } },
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
  app.post("/problems/:problemId/sync", syncProblem);
  app.post("/sparql", runSparql);
  injectOpenApi();
}
