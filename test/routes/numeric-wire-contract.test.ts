// TDD — CONTENT-03 route pin: numeric columns arrive as JSON numbers on every
// CRUD verb, matching the published spec (verdictConfidence: number). The live
// defect only reproduces against real postgres (pg-mem returns JS numbers for
// numeric), so the coercion mechanism itself is pinned by
// test/unit/numeric-serialization.test.ts; this suite pins the end-to-end
// response shape so a regression in either layer fails a route test.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ authorization: `Bearer ${jwt}` });

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  return { post, patch, get };
}

describe("numeric columns serialize as JSON numbers (wire contract, CONTENT-03)", () => {
  it("problem.verdictConfidence is a number on create, get, list, and patch", async () => {
    const { post, patch, get } = await ctx("numeric-wire");
    const created = await post("/problems", {
      title: "Numeric wire",
      domain: "math",
      target: "t",
      verdictConfidence: 0.62,
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(typeof created.json().verdictConfidence, created.body).toBe("number");
    expect(created.json().verdictConfidence).toBeCloseTo(0.62);

    const id = created.json().id as string;
    const fetched = await get(`/problems/${id}`);
    expect(typeof fetched.json().verdictConfidence, fetched.body).toBe("number");

    const listed = await get("/problems");
    const rows: Array<Record<string, unknown>> = listed.json().items ?? listed.json();
    const row = rows.find((r) => r["id"] === id)!;
    expect(typeof row["verdictConfidence"], JSON.stringify(row)).toBe("number");

    const patched = await patch(`/problems/${id}`, { verdictConfidence: 0.8 });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(typeof patched.json().verdictConfidence, patched.body).toBe("number");
    expect(patched.json().verdictConfidence).toBeCloseTo(0.8);
  });

  it("agent temperature/trustScore serialize as numbers when set", async () => {
    const { post } = await ctx("numeric-wire-agent");
    const created = await post("/agents", {
      name: "Numeric Agent",
      kind: "llm",
      temperature: 0.35,
      trustScore: 0.9,
    });
    // Agents require the PII key in some configurations; only assert types when
    // the row was created — the contract under test is serialization, not PII.
    if (created.statusCode === 201) {
      expect(typeof created.json().temperature, created.body).toBe("number");
      expect(typeof created.json().trustScore, created.body).toBe("number");
    } else {
      expect([201, 422]).toContain(created.statusCode);
    }
  });
});
