import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SAAS_1_DB_MODULES = [
  "src/application/crud/factory.ts",
  "src/application/reasoning/routes.ts",
  "src/application/rdf/export.ts",
  "src/application/evaluation/generativeness.ts",
  "src/application/evaluation/metrics.ts",
  "src/application/evaluation/brief.ts",
  "src/application/import/routes.ts",
  "src/application/papers/persist.ts",
  "src/application/dedup-review.ts",
  "src/application/frame/dossier.ts",
  "src/application/frontier.ts",
] as const;

const TENANT_BOUND_REQUEST_MODULES = [
  "src/application/crud/factory.ts",
  "src/application/dedup-review.ts",
  "src/application/evaluation/brief.ts",
  "src/application/evaluation/generativeness.ts",
  "src/application/evaluation/metrics.ts",
  "src/application/frame/dossier.ts",
  "src/application/frontier.ts",
  "src/application/import/routes.ts",
  "src/application/papers/routes.ts",
  "src/application/rdf/export.ts",
  "src/application/rdf/shacl.ts",
  "src/application/rdf/triplestore-routes.ts",
  "src/application/reasoning/routes.ts",
  "src/generated/handlers/commands/AskQuestion.ts",
  "src/generated/handlers/commands/CommitSession.ts",
  "src/generated/handlers/commands/CreateSource.ts",
  "src/generated/handlers/commands/CreateStudio.ts",
  "src/generated/handlers/commands/ResolveQuestion.ts",
  "src/generated/handlers/queries/GetSource.ts",
  "src/generated/handlers/queries/ListClaimsForProblem.ts",
  "src/generated/handlers/queries/ListFactsForProblem.ts",
  "src/generated/handlers/queries/ListSourcesForProblem.ts",
  "src/generated/handlers/queries/ListStudiosForProblem.ts",
] as const;

describe("SaaS readiness architecture", () => {
  it("routes SAAS-1 application database work through currentDb()", () => {
    const directDbImports = SAAS_1_DB_MODULES.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /import\s*\{\s*db\s*\}\s*from\s*["'].*generated\/db\.js["'];/.test(source);
    });

    expect(directDbImports).toEqual([]);
  });

  it("binds tenant-attached request database work through withRequestTenant()", () => {
    const unbound = TENANT_BOUND_REQUEST_MODULES.filter((file) => {
      const source = readFileSync(file, "utf8");
      const attachCount = source.match(/attachTenant\(req\);/g)?.length ?? 0;
      const wrapperCount = source.match(/withRequestTenant\(req/g)?.length ?? 0;
      return attachCount > wrapperCount;
    });

    expect(unbound).toEqual([]);
  });

  it("mounts a first-party tenant lifecycle control plane", () => {
    const buildApp = readFileSync("src/generated/buildApp.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(buildApp).toContain("registerTenantAdminRoutes");
    expect(openapi).toContain("/admin/tenants");
    expect(openapi).toContain("/admin/tenants/{id}/suspend");
    expect(openapi).toContain("/admin/tenants/{id}/offboard");
  });

  it("resolves request roles from tenant memberships, not only JWT claims", () => {
    const tenantMiddleware = readFileSync("src/generated/middleware/tenant.ts", "utf8");

    expect(tenantMiddleware).toContain("memberships");
    expect(tenantMiddleware).toContain("tenant membership is required");
    expect(tenantMiddleware).toContain("setRequestRole(req, membership.role)");
  });

  it("makes the api_keys control-plane table an enforceable auth scheme", () => {
    const authMiddleware = readFileSync("src/generated/middleware/auth.ts", "utf8");
    const crudFactory = readFileSync("src/application/crud/factory.ts", "utf8");
    const crudRegister = readFileSync("src/application/crud/register.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(authMiddleware).toContain("apiKeys");
    expect(authMiddleware).toContain("x-api-key");
    expect(authMiddleware).toContain("apiKeyId");
    expect(crudFactory).toContain("APPLICATION_AUTH_SCHEMES");
    expect(crudRegister).toContain("APPLICATION_AUTH_SCHEMES");
    expect(openapi).toContain("apiKeyAuth");
  });

  it("labels request metrics by tenant for SaaS operations visibility", () => {
    const observability = readFileSync("src/generated/middleware/observability.ts", "utf8");

    expect(observability).toContain("tenant_id");
    expect(observability).toContain("tenantIdFromRequest");
    expect(observability).toContain('?? "none"');
  });

  it("records tenant usage events and enforces tenant quota keys", () => {
    const crudFactory = readFileSync("src/application/crud/factory.ts", "utf8");
    const rateLimit = readFileSync("src/generated/middleware/rateLimit.ts", "utf8");

    expect(crudFactory).toContain("ApiCallUsageRecorded");
    expect(crudFactory).toContain("recordApiCallUsage");
    expect(rateLimit).toContain("tenant:");
    expect(rateLimit).toContain("tenantRateLimitRps");
  });

  it("exposes a first-party tenant usage reporting surface", () => {
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(tenancyRoutes).toContain("tenantUsage");
    expect(tenancyRoutes).toContain("ApiCallUsageRecorded");
    expect(openapi).toContain("/admin/tenants/{id}/usage");
    expect(openapi).toContain("GetTenantUsage");
  });

  it("disables raw tenant SPARQL and uses tenant-scoped RDF graph IRIs", () => {
    const routes = readFileSync("src/application/rdf/triplestore-routes.ts", "utf8");
    const triplestore = readFileSync("src/infrastructure/triplestore.ts", "utf8");

    expect(routes).toContain("Raw SPARQL is disabled");
    expect(routes).toContain("/problems/:problemId/rdf/query");
    expect(routes).not.toMatch(/sparqlQuery\(parsed\.data\.query\)/);
    expect(triplestore).toContain("/tenant/${encodeURIComponent(tenantId)}/problem/");
    expect(triplestore).toContain("problemClaimsQuery");
  });

  it("meters external reasoning usage and enforces a tenant spend ceiling", () => {
    const routes = readFileSync("src/application/reasoning/routes.ts", "utf8");
    const config = readFileSync("src/generated/config.ts", "utf8");
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");

    expect(routes).toContain("ReasoningExternalUsageRecorded");
    expect(routes).toContain("enforceExternalReasoningSpendLimit");
    expect(config).toContain("TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS");
    expect(tenancyRoutes).toContain("externalReasoningCostCents");
  });

  it("routes external reasoning through per-tenant model config instead of only global env hooks", () => {
    const schema = readFileSync("src/generated/db/schema.ts", "utf8");
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");
    const reasoningRoutes = readFileSync("src/application/reasoning/routes.ts", "utf8");

    expect(schema).toContain("tenantModelConfigs");
    expect(schema).toContain("apiKeyEnvVar");
    expect(tenancyRoutes).toContain("/admin/tenants/:id/model-configs/:service");
    expect(reasoningRoutes).toContain("resolveExternalReasoningConfig");
    expect(reasoningRoutes).toContain("tenantModelConfigs");
    expect(reasoningRoutes).toContain("process.env[config.apiKeyEnvVar]");
  });

  it("emits retained deletion certificates with backup expiry evidence for QAS-4 offboarding", () => {
    const schema = readFileSync("src/generated/db/schema.ts", "utf8");
    const tenancyRoutes = readFileSync("src/application/tenancy/routes.ts", "utf8");
    const openapi = readFileSync("src/generated/openapi.ts", "utf8");

    expect(schema).toContain("tenantDeletionCertificates");
    expect(schema).toContain("backupExpiresAt");
    expect(schema).toContain("verificationSummary");
    expect(tenancyRoutes).toContain("createDeletionCertificate");
    expect(tenancyRoutes).toContain("backupExpiryWindowDays");
    expect(tenancyRoutes).toContain("sqlResidualRows");
    expect(openapi).toContain("deletionCertificate");
    expect(openapi).toContain("backupExpiresAt");
  });

  it("keeps QAS-1 tenant isolation proof on a real Postgres gate", () => {
    const packageJson = readFileSync("package.json", "utf8");
    const testSource = readFileSync("test/integration/tenant-rls.postgres.test.ts", "utf8");

    expect(packageJson).toContain("test:postgres-rls");
    expect(packageJson).toContain("REAL_POSTGRES_DATABASE_URL");
    expect(testSource).toContain("relforcerowsecurity");
    expect(testSource).toContain("SET LOCAL ROLE problem_studio_app");
    expect(testSource).toContain("withTenant");
    expect(testSource).toContain("app.tenant_id");
  });
});
