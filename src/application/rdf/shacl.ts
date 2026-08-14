// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 1 — SHACL validation, evaluated in the triple store.
//
//   GET /problems/:id/validate → refresh the problem's RDF mirror, then run the
//                                ClaimShape constraints and return a conformance
//                                report { conforms, violations[] }.
//
// SHACL constraints are themselves SPARQL (SHACL-SPARQL), so rather than add a
// second engine we evaluate the §3.2 ClaimShape as SPARQL "violation" queries
// against the problem's named graph in Fuseki. This is config-gated (501 when
// FUSEKI_URL is unset) and runs OFF the write path on purpose: filing a claim
// must never depend on the triple store being up (PALS's LAW — writes stay
// independent; validation is an explicit, on-demand step).

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { Errors } from "../errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import { isEnabled, loadProblemGraph, problemGraphIri, sparqlQuery } from "../../infrastructure/triplestore.js";
import { serializeProblem } from "./export.js";

const READ_ROLES = ["viewer", "researcher", "admin"];
const AP = "PREFIX ap: <https://example.org/academic-paper/>";

interface Shape {
  name: string;
  message: string;
  /** A SPARQL SELECT binding ?focus = each node that VIOLATES the constraint. */
  query: (graphIri: string) => string;
}

// The §3.2 ClaimShape, expressed as SHACL-SPARQL constraint queries.
const SHAPES: Shape[] = [
  {
    name: "ClaimHasStatement",
    message: "ap:Claim must declare an ap:statement (sh:minCount 1)",
    query: (g) => `${AP} SELECT ?focus WHERE { GRAPH <${g}> { ?focus a ap:Claim . FILTER NOT EXISTS { ?focus ap:statement ?s } } }`,
  },
  {
    name: "ClaimAboutRequiresProperty",
    message: "a claim with ap:about must also declare ap:measuredProperty (a complete subject·predicate triple)",
    query: (g) => `${AP} SELECT ?focus WHERE { GRAPH <${g}> { ?focus a ap:Claim ; ap:about ?e . FILTER NOT EXISTS { ?focus ap:measuredProperty ?p } } }`,
  },
  {
    name: "ClaimPropertyRequiresAbout",
    message: "a claim with ap:measuredProperty must also declare ap:about (a complete subject·predicate triple)",
    query: (g) => `${AP} SELECT ?focus WHERE { GRAPH <${g}> { ?focus a ap:Claim ; ap:measuredProperty ?p . FILTER NOT EXISTS { ?focus ap:about ?e } } }`,
  },
];

export interface ShaclViolation {
  shape: string;
  focusNode: string;
  message: string;
}

async function validate(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "ValidateProblemShapes");
  if (!isEnabled()) {
    throw Errors.notImplemented("triple store is not configured (FUSEKI_URL unset)", { action: "escalate" });
  }

  const id = (req.params as { problemId: string }).problemId;
  const tenantId = req.tenant!.tenantId;
  const turtle = await withRequestTenant(req, async () => serializeProblem(id));
  if (turtle == null) throw Errors.notFound({ resource: "Problem", id, path: "/problemId" });
  await loadProblemGraph(tenantId, id, turtle); // validate current state

  const graph = problemGraphIri(tenantId, id);
  const violations: ShaclViolation[] = [];
  for (const shape of SHAPES) {
    const res = await sparqlQuery(shape.query(graph));
    for (const b of res.results.bindings) {
      violations.push({ shape: shape.name, focusNode: b.focus?.value ?? "", message: shape.message });
    }
  }
  reply.code(200);
  return { conforms: violations.length === 0, violations, shapesChecked: SHAPES.map((s) => s.name) };
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  paths["/problems/{problemId}/validate"] = {
    get: {
      operationId: "ValidateProblemShapes",
      summary: "Validate a problem's RDF against the SHACL ClaimShape (FRAME Phase 1)",
      tags: ["rdf"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "Conformance report",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  conforms: { type: "boolean" },
                  violations: { type: "array", items: { type: "object", additionalProperties: true } },
                  shapesChecked: { type: "array", items: { type: "string" } },
                },
                required: ["conforms", "violations"],
              },
            },
          },
        },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
        "501": { description: "triple store not configured", content: problem },
      },
    },
  };
}

/** Register the SHACL validation route + RBAC. */
export function registerShaclRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  POLICIES["ValidateProblemShapes"] = { schemes: [...APPLICATION_AUTH_SCHEMES], combinator: "one_of" };
  ROLE_PREDICATES["ValidateProblemShapes"] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const r = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return READ_ROLES.some((x) => r.includes(x));
  };
  app.get("/problems/:problemId/validate", validate);
  injectOpenApi();
}
