// Server bootstrap

import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { handleError } from "./problem.js";
import { Errors } from "../application/errors/factories.js";
import { registerRoutes } from "./router.js";
import { openapi as __openapi } from "./openapi.js";
import fastifySwagger from "@fastify/swagger";
import fastifySwaggerUi from "@fastify/swagger-ui";
import fastifyStatic from "@fastify/static";
import { dirname as __dirname1 } from "node:path";
import { createRequire as __createRequire } from "node:module";
// CR9: rateLimit is no longer registered as an onRequest hook because the
// hook fires before any handler authenticates the request, which is where
// req.auth.subject (the bucket key) is populated. Each emitted handler now
// calls rateLimit() inline after authenticate so per-tenant / per-principal
// rate limiting actually works. The middleware is imported per-handler.
//
// CR16 (rc3 B-7): /readyz still needs throttling — it runs unauthenticated
// DB + outbound JWKS work and would otherwise be a DoS amplification
// vector. We call rateLimit() at the top of the /readyz handler so the
// per-IP fallback (req.auth is unset) caps probes.
import { rateLimit } from "./middleware/rateLimit.js";
import { log, instrumentRequests, mountMetricsEndpoint } from "./middleware/observability.js";
import { pool } from "./db.js";
// frame_core reconciliation: uniform CRUD surface for the frame_core domain
// (real Drizzle persistence). Lives in the human-owned src/application zone.
import { registerCrudRoutes } from "../application/crud/register.js";
import { registerDedupReviewRoutes } from "../application/dedup-review.js";
import { registerPaperRoutes } from "../application/papers/routes.js";
import { registerRdfExportRoutes } from "../application/rdf/export.js";
import { registerTripleStoreRoutes } from "../application/rdf/triplestore-routes.js";
import { registerShaclRoutes } from "../application/rdf/shacl.js";
import { registerReasoningRoutes } from "../application/reasoning/routes.js";
import { registerFrontierRoutes } from "../application/frontier.js";
import { registerVocabularyRoutes } from "../application/frame/vocabulary.js";
import { registerReconcileRoutes } from "../application/frame/reconcile.js";
import { registerSystemStateRoutes } from "../application/frame/system-state.js";
import { registerQuotationResolveRoute } from "../application/quotations/resolve-route.js";
import { registerDossierRoutes } from "../application/frame/dossier.js";
import { registerSlateRoutes } from "../application/frame/slate.js";
import { registerSweepRoutes } from "../application/frame/sweep.js";
import { registerConflictRoutes } from "../application/frame/conflicts.js";
import { registerLeaseRoutes } from "../application/frame/leases.js";
import { registerSessionFeedRoutes } from "../application/frame/session-feed.js";
import { registerMergeRoutes } from "../application/frame/merge.js";
import { registerEvaluationRoutes } from "../application/evaluation/generativeness.js";
import { registerBriefRoutes } from "../application/evaluation/brief.js";
import { registerMetricsRoutes } from "../application/evaluation/metrics.js";
import { registerImportRoutes } from "../application/import/routes.js";
import { registerTenantAdminRoutes } from "../application/tenancy/routes.js";
import { registerAuthRoutes } from "../application/auth/routes.js";
import { registerDemoRoutes } from "../application/demo/routes.js";

export interface BuildAppDeps {
  log?: any;
  db?: any;
  pool?: any;
  onRoute?: (route: any) => void;
}

export async function buildApp(deps: BuildAppDeps = {}) {
  // N5-8 (rc5 boot blocker): Fastify v5 requires `loggerInstance` for a
  // pre-built pino instance; `logger` is reserved for a config object.
  // Pre-fix the emitter passed `{ logger: <pino instance> }` against
  // fastify ^5.x and the server failed to boot with FST_ERR_LOG_INVALID_LOGGER_CONFIG.
  // The harness can still pass `{ log: false }` to disable logging entirely
  // — that maps to fastify's `logger: false` shape.
  const logSource = deps.log ?? log;
  const fastifyOpts = logSource === false
    ? { logger: false as const }
    : { loggerInstance: logSource };
  const app = Fastify(fastifyOpts);

  if (deps.onRoute) app.addHook("onRoute", deps.onRoute);

  await app.register(helmet);
  // Persist8: CORS policy derived from the spec's non_functional.cors.
  // Falls back to permissive { origin: true } only when the spec omits the
  // allow_origins list — an explicit empty array means "no origins allowed".
  await app.register(cors, {
    origin: true,
    // The default (GET,HEAD,POST) silently blocked every browser-origin
    // PUT/PATCH/DELETE the API itself serves (Settings saves, claim PATCHes).
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });

  // Swagger UI at /docs. `mode: "static"` feeds the same
  // `openapi` constant the /openapi.json route uses, so the rendered
  // UI and the served document never diverge.
  await app.register(fastifySwagger, { mode: "static", specification: { document: __openapi as any } });
  await app.register(fastifySwaggerUi, { routePrefix: "/docs" });
  // Redoc at /redoc. Bundled locally via @fastify/static — no CDN.
  const __require = __createRequire(import.meta.url);
  const __redocBundle = __require.resolve("redoc/bundles/redoc.standalone.js");
  await app.register(fastifyStatic, {
    root: __dirname1(__redocBundle),
    prefix: "/redoc/",
    decorateReply: false,
  });
  const __redocHtml = "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>Problem Studio Backend Specification — API Reference</title>\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head>\n<body><redoc spec-url=\"/openapi.json\"></redoc>\n<script src=\"/redoc/redoc.standalone.js\"></script>\n</body></html>";
  app.get("/redoc", async (_req, reply) => {
    reply.type("text/html").send(__redocHtml);
  });

  // G13: per-request metrics (counter + duration histogram) flow through
  // Fastify's onRequest/onResponse hooks. /metrics exposes the Prometheus
  // text format (https://prometheus.io/docs/instrumenting/exposition_formats/).
  instrumentRequests(app);
  mountMetricsEndpoint(app, "/metrics");

  // CR9: rate limiting is performed inside each handler (after authenticate)
  // so the bucket key has access to req.auth.subject. Health and metrics
  // endpoints have no handler that calls authenticate, so they are
  // automatically excluded — no special case needed here.

  app.get("/healthz", async () => ({ ok: true }));
  // Persist9: readiness probe checks actual dependencies instead of lying.
  // Liveness stays unconditional (process is alive); readiness confirms the
  // service can handle traffic (DB reachable, critical env vars present).
  app.get("/readyz", async (req, reply) => {
    // CR16 (rc3 B-7): rate-limit the readiness probe per source IP. The probe
    // runs DB + outbound HTTP work; without throttling a scraper can drive
    // arbitrary backend load through it. The bucket key falls through to
    // ip:<addr> because req.auth is not set on this route.
    rateLimit(req, reply);
    const checks: Record<string, "ok" | "fail"> = {};
    try { await (pool as any).query("SELECT 1"); checks.database = "ok"; }
    catch { checks.database = "fail"; }
    // P-READY: JWKS reachability — only checked when JWT-bearing schemes exist.
    const __jwksUri = process.env.JWKS_URI;
    if (__jwksUri) {
      try {
        const { get } = await import(__jwksUri.startsWith("https") ? "https" : "http");
        await new Promise<void>((resolve, reject) => {
          const jwksReq = get(__jwksUri, (res: any) => { res.resume(); resolve(); });
          jwksReq.on("error", reject);
          jwksReq.setTimeout(3000, () => { jwksReq.destroy(); reject(new Error("timeout")); });
        });
        checks.jwks = "ok";
      } catch { checks.jwks = "fail"; }
    }
    const allOk = Object.values(checks).every((v) => v === "ok");
    reply.code(allOk ? 200 : 503);
    return { ok: allOk, checks };
  });

  registerRoutes(app);
  // Full CRUD for every frame_core entity (agents, works, quotations, evidence,
  // citations, verifications, findings, claim-resolutions, fact-relationships,
  // disputes, claim-corrections, claim-audit-log) plus the reshaped
  // problems/claims/facts. Registered after registerRoutes so the CRUD layer
  // owns the plain /problems, /claims, /facts create/get paths.
  registerCrudRoutes(app);
  // FRAME Phase 1a review/resolve surface for semantic dedup verdicts.
  registerDedupReviewRoutes(app);
  // Paper read/write paths: GET /problems/:id/paper, POST /problems/:id/import.
  registerPaperRoutes(app);
  // FRAME Phase 1 read-only RDF mirror: GET /problems/:id/export (Turtle).
  registerRdfExportRoutes(app);
  // FRAME Phase 1 triple-store surface: POST /problems/:id/sync, POST /sparql.
  registerTripleStoreRoutes(app);
  // FRAME Phase 1 SHACL validation: GET /problems/:id/validate.
  registerShaclRoutes(app);
  // FRAME Phase 2 reasoning engine: advisory extraction, OWL-style inference,
  // and explicit SQL materialization after review.
  registerReasoningRoutes(app);
  // FRAME DM-4: derived frontier over structural knowledge. Read-only by
  // design: frontier entries are computed from constructions/obstructions.
  registerFrontierRoutes(app);
  // FRAME Phase 3 (Evaluate): GET /problems/:id/generativeness scorecard.
  registerEvaluationRoutes(app);
  // FRAME Phase 3 (Evaluate): GET /problems/:id/brief (Next Researcher brief).
  registerBriefRoutes(app);
  // FRAME §8: GET /problems/:id/metrics (data-backed success metrics).
  registerMetricsRoutes(app);
  // FRAME Phase 4 (Scale): POST /problems/:id/bibliography/import (arXiv/PubMed).
  registerImportRoutes(app);
  // SaaS control plane: platform-operator tenant provision/suspend/offboard.
  registerTenantAdminRoutes(app);
  registerAuthRoutes(app);
  registerDemoRoutes(app);

  // GET /frame/vocabulary — mechanized FRAME vocabulary + rules (live enums +
  // canonical docs). Public reference data; cannot drift from the enforced schema.
  registerVocabularyRoutes(app);

  // POST /problems/:id/reconcile — ADR-0027 (A5): derive where stored state
  // disagrees with what the record supports, record each divergence as a
  // conformance finding, and (enforcing posture only, gated on the operator's
  // RECONCILE_ENFORCE_ENABLED) act on it. Report-only by default.
  registerReconcileRoutes(app);

  // GET /system/state — ADR-0027 (A6): the rules, the ledger, the divergence and
  // the COVERAGE in one call, so "no divergence" and "not checked" are
  // distinguishable without visiting three surfaces and joining by hand.
  registerSystemStateRoutes(app);

  // POST /quotations/:id/resolve — ADR-0005 resolvable evidence: check the
  // quotation against the doc-ray/scrapper span its sourceLocator cites and
  // record the outcome (quotation stamp + GT-4 gate record + outbox event).
  registerQuotationResolveRoute(app);

  // GET /problems/:id/dossier — the full problem read-model in one call
  // (problem + every problem-scoped collection + derived frontier/bibliography),
  // mechanized from the entity registry. Replaces a client's ~20-call fan-out.
  registerDossierRoutes(app);
  registerSlateRoutes(app);
  registerSweepRoutes(app);
  registerConflictRoutes(app);
  registerLeaseRoutes(app);
  registerSessionFeedRoutes(app);
  registerMergeRoutes(app);

  app.setErrorHandler((err, req, reply) => handleError(req, reply, err));
  // G6: align Fastify's catch-all 404 with the problem+json envelope so the
  // real backend and the IR sandbox produce equivalent body shapes for
  // unknown routes (Fastify's default emits { error, message, statusCode }).
  app.setNotFoundHandler((req, reply) => {
    return handleError(req, reply, Errors.routeNotFound({ method: req.method, path: req.url || "" }));
  });

  return app;
}
