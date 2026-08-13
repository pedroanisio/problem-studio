// Spec-conformance contract (MCP feedback F1): the published OpenAPI types
// optional fields as ABSENT-when-unset, never null — but drizzle rows carry
// explicit nulls for NULL columns, and serializeRow used to pass them through.
// Consumers that validate responses against the published contract (the SDK's
// PALS boundary) fail closed on any real, sparse row. This suite pins the
// conformance rule: a response never carries a null-valued key.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

beforeEach(() => __resetRateLimit());

function nullKeys(obj: Record<string, unknown>): string[] {
  return Object.entries(obj)
    .filter(([, v]) => v === null)
    .map(([k]) => k);
}

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  return { post, get };
}

describe("sparse rows serialize without explicit nulls (published-contract conformance)", () => {
  it("a minimal problem: create, get, and list responses carry no null-valued keys", async () => {
    const { post, get } = await ctx("sparse-problem");
    const created = await post("/problems", { title: "Sparse", domain: "math", target: "t" });
    expect(created.statusCode, created.body).toBe(201);
    expect(nullKeys(created.json()), created.body).toEqual([]);

    const fetched = await get(`/problems/${created.json().id}`);
    expect(fetched.statusCode).toBe(200);
    expect(nullKeys(fetched.json()), fetched.body).toEqual([]);

    const listed = await get("/problems");
    expect(listed.statusCode).toBe(200);
    const rows: Array<Record<string, unknown>> = listed.json().items ?? listed.json();
    for (const row of rows) expect(nullKeys(row), JSON.stringify(row)).toEqual([]);
  });

  it("a minimal work (optional doi/url/year unset) round-trips without nulls", async () => {
    const { post, get } = await ctx("sparse-work");
    const created = await post("/works", { kind: "journal-article", title: "Sparse work" });
    expect(created.statusCode, created.body).toBe(201);
    expect(nullKeys(created.json()), created.body).toEqual([]);
    const fetched = await get(`/works/${created.json().id}`);
    expect(nullKeys(fetched.json()), fetched.body).toEqual([]);
  });

  it("PATCHing a field does not resurrect nulls elsewhere on the row", async () => {
    const { post, get } = await ctx("sparse-patch");
    const created = await post("/problems", { title: "Sparse patch", domain: "math", target: "t" });
    const id = created.json().id;
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher"], sub: "sparse-patch-2" });
    const patched = await app.inject({
      method: "PATCH",
      url: `/problems/${id}`,
      headers: auth(jwt),
      payload: { title: "Sparse patch 2" },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(nullKeys(patched.json()), patched.body).toEqual([]);
    const fetched = await get(`/problems/${id}`);
    expect(nullKeys(fetched.json())).toEqual([]);
  });
});
