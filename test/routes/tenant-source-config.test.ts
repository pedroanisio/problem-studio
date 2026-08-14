// TDD (red) — per-tenant source-system config (doc_ray, scrapper) through the
// existing tenant model-config surface. The admin API already stores per-tenant
// external endpoints for canonical_extractor/owl_reasoner with the secret kept
// as an ENV VAR NAME, never the secret itself. This extends the same machinery
// to the two citation source systems, and the source-resolver consults the
// tenant's enabled config BEFORE falling back to the process-wide env hooks.
//   - doc_ray config maps to the managed MCP surface (endpointUrl -> mcpUrl,
//     env[apiKeyEnvVar] -> Bearer token; ADR-0005's DOC_RAY_MCP_* pair).
//   - scrapper config maps endpointUrl -> base URL, and when apiKeyEnvVar is
//     set the resolved secret travels on authHeaderName (default authorization
//     as a Bearer) — config that would otherwise be silently ignored is not.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const SPAN = "The determinant bound follows from Hadamard's inequality applied row-wise.";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
const opsJwt = (signTestJwt: (c: Record<string, unknown>) => Promise<string>) =>
  signTestJwt({ role: "ops_admin", roles: ["ops_admin"], sub: "ops" });

beforeEach(() => __resetRateLimit());
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.DOC_RAY_URL;
  delete process.env.DOC_RAY_MCP_URL;
  delete process.env.DOC_RAY_MCP_TOKEN;
  delete process.env.SCRAPPER_URL;
  delete process.env.TENANT_DRAY_TOKEN;
  delete process.env.TENANT_SCRAP_KEY;
});

/** Capture every outbound fetch; reply with a scrapper-shaped span payload. */
function stubCapturingScrapper(text = SPAN) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  vi.stubGlobal("fetch", async (url: any, init?: any) => {
    calls.push({ url: String(url), headers: { ...(init?.headers ?? {}) } });
    return new Response(JSON.stringify({ text_content: text }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  return calls;
}

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const ops = auth(await opsJwt(signTestJwt));
  // The harness tenant may or may not have a control-plane row yet; ensure it.
  await app.inject({
    method: "POST",
    url: "/admin/tenants",
    headers: ops,
    payload: { id: "test-tenant_id", name: "harness tenant", ownerUserId: "owner-harness" },
  });
  const putConfig = (service: string, payload: Record<string, unknown>) =>
    app.inject({ method: "PUT", url: `/admin/tenants/test-tenant_id/model-configs/${service}`, headers: ops, payload });
  const problem = (await post("/problems", { title: `src-cfg ${sub}`, domain: "d", target: "t" })).json();
  const work = (
    await post("/works", { kind: "journal-article", title: "On Hadamard bounds", peerReview: "peer-reviewed" })
  ).json();
  const scrapperQuotation = async () =>
    (
      await post("/quotations", {
        problemId: problem.id,
        workId: work.id,
        locator: "p. 12",
        body: SPAN.slice(4, 60),
        bodyLanguage: "en",
        sourceLocator: { system: "scrapper", captureId: `cap-${sub}` },
      })
    ).json();
  return { app, post, putConfig, problem, scrapperQuotation };
}

describe("admin surface accepts the two source systems", () => {
  it("PUT model-configs/doc_ray and /scrapper store per-tenant endpoints; unknown service still 422", async () => {
    const { putConfig } = await ctx("admin");
    const dray = await putConfig("doc_ray", {
      endpointUrl: "http://tenant-dray.local/mcp",
      apiKeyEnvVar: "TENANT_DRAY_TOKEN",
    });
    expect(dray.statusCode, dray.body).toBe(200);
    expect(dray.json()).toMatchObject({ service: "doc_ray", endpointUrl: "http://tenant-dray.local/mcp", apiKeyConfigured: true });

    const scrap = await putConfig("scrapper", {
      endpointUrl: "http://tenant-scrap.local",
      apiKeyEnvVar: "TENANT_SCRAP_KEY",
      authHeaderName: "x-api-key",
    });
    expect(scrap.statusCode, scrap.body).toBe(200);
    expect(scrap.json()).toMatchObject({ service: "scrapper", authHeaderName: "x-api-key" });

    expect((await putConfig("random_provider", { endpointUrl: "http://x.local" })).statusCode).toBe(422);
  });
});

describe("the source-resolver consults tenant config before env", () => {
  it("doc_ray: resolve targets the tenant MCP endpoint with the env-referenced Bearer token", async () => {
    const { post, putConfig, scrapperQuotation: _unused, problem } = await ctx("dray");
    process.env.TENANT_DRAY_TOKEN = "tenant-secret-token";
    process.env.DOC_RAY_MCP_URL = "http://env-dray.local/mcp"; // must LOSE to tenant config
    await putConfig("doc_ray", { endpointUrl: "http://tenant-dray.local/mcp", apiKeyEnvVar: "TENANT_DRAY_TOKEN" });

    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    vi.stubGlobal("fetch", async (url: any, init?: any) => {
      calls.push({ url: String(url), headers: { ...(init?.headers ?? {}) } });
      return new Response("not json", { status: 500 });
    });

    const work = (
      await post("/works", { kind: "journal-article", title: "W dray", peerReview: "peer-reviewed" })
    ).json();
    const quotation = (
      await post("/quotations", {
        problemId: problem.id,
        workId: work.id,
        locator: "p. 12",
        body: SPAN.slice(4, 60),
        bodyLanguage: "en",
        sourceLocator: { system: "doc-ray", documentId: "doc-1", ordinalStart: 41, ordinalEnd: 42 },
      })
    ).json();
    await post(`/quotations/${quotation.id}/resolve`);

    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0].url.startsWith("http://tenant-dray.local/mcp"), calls[0].url).toBe(true);
    const authHeader = Object.entries(calls[0].headers).find(([k]) => k.toLowerCase() === "authorization")?.[1];
    expect(authHeader).toBe("Bearer tenant-secret-token");
  });

  it("scrapper: resolve targets the tenant URL and carries the configured auth header", async () => {
    const { post, putConfig, scrapperQuotation } = await ctx("scrap");
    process.env.TENANT_SCRAP_KEY = "scrap-secret";
    process.env.SCRAPPER_URL = "http://env-scrap.local"; // must LOSE to tenant config
    await putConfig("scrapper", {
      endpointUrl: "http://tenant-scrap.local",
      apiKeyEnvVar: "TENANT_SCRAP_KEY",
      authHeaderName: "x-api-key",
    });
    const calls = stubCapturingScrapper();

    const quotation = await scrapperQuotation();
    const res = await post(`/quotations/${quotation.id}/resolve`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().match).toBe(true);
    expect(calls[0].url.startsWith("http://tenant-scrap.local/"), calls[0].url).toBe(true);
    const header = Object.entries(calls[0].headers).find(([k]) => k.toLowerCase() === "x-api-key")?.[1];
    expect(header).toBe("scrap-secret");
  });

  it("a DISABLED tenant config is ignored: env fallback wins", async () => {
    const { post, putConfig, scrapperQuotation } = await ctx("disabled");
    process.env.SCRAPPER_URL = "http://env-scrap.local";
    await putConfig("scrapper", { endpointUrl: "http://tenant-scrap.local", enabled: false });
    const calls = stubCapturingScrapper();

    const quotation = await scrapperQuotation();
    const res = await post(`/quotations/${quotation.id}/resolve`);
    expect(res.statusCode, res.body).toBe(200);
    expect(calls[0].url.startsWith("http://env-scrap.local/"), calls[0].url).toBe(true);
  });

  it("no tenant config, no env: the error still names the env hook (unchanged contract)", async () => {
    const { post, scrapperQuotation } = await ctx("none");
    const quotation = await scrapperQuotation();
    const res = await post(`/quotations/${quotation.id}/resolve`);
    expect([422, 502]).toContain(res.statusCode);
    expect(res.body).toContain("SCRAPPER_URL");
  });
});

describe("the sweep's Phase B recheck honors tenant config (integration path)", () => {
  it("budgeted sweep rechecks through the tenant scrapper endpoint", async () => {
    const { post, putConfig, scrapperQuotation } = await ctx("sweep");
    await putConfig("scrapper", { endpointUrl: "http://tenant-scrap.local", apiKeyEnvVar: "TENANT_SCRAP_KEY" });
    process.env.TENANT_SCRAP_KEY = "scrap-secret";
    const calls = stubCapturingScrapper();

    const quotation = await scrapperQuotation();
    expect((await post(`/quotations/${quotation.id}/resolve`)).statusCode).toBe(200);
    const before = calls.length;

    const { problem } = await (async () => ({ problem: (quotation as { problemId: string }) }))();
    const sweep = await post(`/problems/${quotation.problemId}/sweep`, { budget: 1 });
    expect(sweep.statusCode, sweep.body).toBe(200);
    expect(calls.length).toBeGreaterThan(before);
    expect(calls[calls.length - 1].url.startsWith("http://tenant-scrap.local/"), calls[calls.length - 1].url).toBe(true);
  });
});
