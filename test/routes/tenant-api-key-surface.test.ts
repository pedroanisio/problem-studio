// Tenant-realm auth parity (MCP feedback F2): a tenant API key can already
// read and write every CRUD row, but the DERIVED views of the same data
// (dossier, frontier, brief) and the ADR-0005 resolve command were
// bearer-only — a 401 wall for the MCP tenant realm, which authenticates
// with x-api-key by design (ADR 0008 realm separation). This suite pins:
// every tenant-facing hand-written route accepts APPLICATION_AUTH_SCHEMES.
import crypto from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

let seq = 0;
const suffix = () => `akx-${Date.now()}-${seq++}`;
const bearer = (jwt: string) => ({ authorization: "Bearer " + jwt });
const apiKeyHash = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

beforeEach(() => __resetRateLimit());

async function apiKeyCtx() {
  const { app, pool, signTestJwt } = await getRouteHarness();
  const tenantId = suffix();
  const key = `psk_live_${tenantId}`;
  const ops = await signTestJwt({ tenant_id: "ops-tenant", role: "ops_admin", roles: ["admin"], sub: `ops-${tenantId}` });
  const provisioned = await app.inject({
    method: "POST",
    url: "/admin/tenants",
    headers: bearer(ops),
    payload: { id: tenantId, name: `Tenant ${tenantId}` },
  });
  expect(provisioned.statusCode, provisioned.body).toBe(201);
  await pool.query(
    'INSERT INTO "api_keys" ("id","tenant_id","hash","created_at","revoked_at") VALUES ($1,$2,$3,$4,$5)',
    [`key-${tenantId}`, tenantId, apiKeyHash(key), new Date(), null],
  );
  const headers = { "x-api-key": key };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: "API-key surface", domain: "math", target: "t" })).json();
  return { post, get, problem };
}

describe("tenant API key reaches the derived read-models", () => {
  it("GET dossier / frontier / brief return 200 under x-api-key", async () => {
    const { get, problem } = await apiKeyCtx();
    for (const path of [`/problems/${problem.id}/dossier`, `/problems/${problem.id}/frontier`, `/problems/${problem.id}/brief`]) {
      const res = await get(path);
      expect(res.statusCode, `${path} → ${res.body}`).toBe(200);
    }
  });

  it("review-queue listing works under x-api-key", async () => {
    const { get } = await apiKeyCtx();
    const res = await get("/dedup-reviews");
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("tenant API key reaches the ADR-0005 resolve command", () => {
  it("POST /quotations/{id}/resolve authenticates (422 no-locator, never 401)", async () => {
    const { post, problem } = await apiKeyCtx();
    const work = (await post("/works", { kind: "journal-article", title: "W" })).json();
    expect(work.id, JSON.stringify(work)).toBeTruthy();
    const quotation = (
      await post("/quotations", { problemId: problem.id, workId: work.id, locator: "p. 1", body: "q", bodyLanguage: "en" })
    ).json();
    expect(quotation.id, JSON.stringify(quotation)).toBeTruthy();

    const res = await post(`/quotations/${quotation.id}/resolve`);
    expect(res.statusCode, res.body).not.toBe(401);
    expect(res.statusCode, res.body).toBe(422); // no sourceLocator — auth succeeded, law fired
  });
});
