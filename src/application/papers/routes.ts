// src/application extension zone — HTTP transport for the paper read/write paths.
//   GET  /problems/:id/paper   → compose the problem into an academic-paper doc
//   POST /problems/:id/import  → ingest an academic-paper doc into the problem
// Both run the production middleware chain (authenticate → rateLimit → tenant →
// authorize) and are RBAC-gated. Registered from buildApp() after the CRUD routes.

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { composeAcademicPaper } from "./compose.js";
import { ingestAcademicPaper } from "./ingest.js";
import { importBundle, loadProblemBundle } from "./persist.js";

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

async function readPreamble(req: FastifyRequest, reply: FastifyReply, op: string): Promise<void> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, op);
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const idParam = [{ name: "id", in: "path", required: true, schema: { type: "string" } }];
  const problemErr = {
    "401": { description: "unauthorized", content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } } },
    "403": { description: "forbidden", content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } } },
    "404": { description: "not_found", content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } } },
  };
  paths["/problems/{id}/paper"] = {
    get: {
      operationId: "ExportProblemPaper",
      summary: "Compose a problem into an academic-paper document (write path)",
      tags: ["papers"],
      parameters: idParam,
      responses: {
        "200": { description: "Academic-paper document + lossy-projection notes", content: { "application/json": { schema: { type: "object", properties: { paper: { type: "object" }, dropped: { type: "array", items: { type: "string" } } }, required: ["paper", "dropped"] } } } },
        ...problemErr,
      },
    },
  };
  paths["/problems/{id}/import"] = {
    post: {
      operationId: "ImportProblemPaper",
      summary: "Ingest a structured academic-paper document into a problem (read path)",
      tags: ["papers"],
      parameters: idParam,
      requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { paper: { type: "object" } }, required: ["paper"] } } } },
      responses: {
        "201": { description: "Imported entity counts + skipped-row notes", content: { "application/json": { schema: { type: "object" } } } },
        "422": { description: "validation_failed", content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } } },
        ...problemErr,
      },
    },
  };
}

export function registerPaperRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("ExportProblemPaper", READ_ROLES);
  registerPolicies("ImportProblemPaper", WRITE_ROLES);

  app.get("/problems/:id/paper", async (req, reply) => {
    await readPreamble(req, reply, "ExportProblemPaper");
    return withRequestTenant(req, async () => {
      const id = (req.params as { id: string }).id;
      const bundle = await loadProblemBundle(id);
      if (!bundle) throw Errors.notFound("Problem not found");
      const { doc, dropped } = composeAcademicPaper(bundle);
      reply.code(200);
      return { paper: doc, dropped };
    });
  });

  app.post("/problems/:id/import", async (req, reply) => {
    await readPreamble(req, reply, "ImportProblemPaper");
    const id = (req.params as { id: string }).id;
    const body = (req.body ?? {}) as { paper?: unknown };
    if (!body.paper || typeof body.paper !== "object") {
      throw Errors.validationFailed("body must be an academic-paper document with a `paper` object");
    }
    const { bundle, skipped } = ingestAcademicPaper(body as any);
    return withRequestTenant(req, async () => {
      if (!(await loadProblemBundle(id))) throw Errors.notFound("Problem not found");
      const imported = await importBundle(id, bundle);
      reply.code(201);
      return { imported, skipped };
    });
  });

  injectOpenApi();
}
