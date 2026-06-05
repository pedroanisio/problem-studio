// Branch coverage for the defensive paths in every route module's RBAC role
// predicate. Each module registers ROLE_PREDICATES[op] = (ctx) => {
//   const roles = Array.isArray(subject?.roles) ? subject.roles : [];  ...
// } — and the `: []` (roles-not-an-array) and missing-subject branches are never
// hit by the route tests (which always send a valid roles array). This exercises
// them directly: for EVERY registered predicate, no-roles inputs must deny.
//
// Test-only; imports register fns and invokes the predicate closures. No harness
// (so the auth.ts JWKS snapshot is irrelevant), no source changes.
import { describe, it, expect } from "vitest";
import Fastify from "fastify";
import { ROLE_PREDICATES } from "../../src/generated/middleware/rbac.js";
import { registerCrudRoutes } from "../../src/application/crud/register.js";
import { registerDedupReviewRoutes } from "../../src/application/dedup-review.js";
import { registerRdfExportRoutes } from "../../src/application/rdf/export.js";
import { registerTripleStoreRoutes } from "../../src/application/rdf/triplestore-routes.js";
import { registerShaclRoutes } from "../../src/application/rdf/shacl.js";
import { registerReasoningRoutes } from "../../src/application/reasoning/routes.js";
import { registerEvaluationRoutes } from "../../src/application/evaluation/generativeness.js";
import { registerBriefRoutes } from "../../src/application/evaluation/brief.js";
import { registerMetricsRoutes } from "../../src/application/evaluation/metrics.js";
import { registerImportRoutes } from "../../src/application/import/routes.js";
import { registerFrontierRoutes } from "../../src/application/frontier.js";
import { registerPaperRoutes } from "../../src/application/papers/routes.js";

// Populate POLICIES / ROLE_PREDICATES by registering every module onto throwaway apps.
const registrars = [
  registerCrudRoutes,
  registerDedupReviewRoutes,
  registerRdfExportRoutes,
  registerTripleStoreRoutes,
  registerShaclRoutes,
  registerReasoningRoutes,
  registerEvaluationRoutes,
  registerBriefRoutes,
  registerMetricsRoutes,
  registerImportRoutes,
  registerFrontierRoutes,
  registerPaperRoutes,
];
for (const reg of registrars) reg(Fastify() as any);

describe("RBAC role predicates — no-roles inputs deny (defensive branches)", () => {
  const ops = Object.keys(ROLE_PREDICATES);

  it("registered a non-trivial set of operations", () => {
    expect(ops.length).toBeGreaterThan(20); // CRUD (35×5) + the bespoke routes
  });

  it("every predicate denies when roles is not an array (the `: []` branch)", () => {
    for (const op of ops) {
      expect(ROLE_PREDICATES[op]({ subject: { roles: "not-an-array" } }), op).toBe(false);
    }
  });

  it("every predicate denies when the subject is absent", () => {
    for (const op of ops) {
      expect(ROLE_PREDICATES[op]({}), op).toBe(false);
      expect(ROLE_PREDICATES[op]({ subject: {} }), op).toBe(false);
    }
  });

  it("a writer role is admitted by at least one operation (sanity: predicates aren't all-deny)", () => {
    const admitted = ops.some((op) => ROLE_PREDICATES[op]({ subject: { roles: ["admin"] } }) === true);
    expect(admitted).toBe(true);
  });
});
