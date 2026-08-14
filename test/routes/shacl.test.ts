// SHACL validation route in DISABLED mode (no FUSEKI_URL) → 501. The live
// (enabled) conformance check is in test/integration/triplestore.live.test.ts.
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

describe("GET /problems/:id/validate — disabled (no FUSEKI_URL)", () => {
  it("returns 501 when the triple store is not configured", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
    const p = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })).json();
    const res = await app.inject({ method: "GET", url: `/problems/${p.id}/validate`, headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(501);
    expect(res.json().title).toBe("not_implemented");
  });

  // A4 at the route boundary: an UNCONFIGURED capability is not an abandoned
  // one. `abandon` tells an agent to stop pursuing this capability forever;
  // setting FUSEKI_URL enables it, so the honest instruction is `escalate`.
  it("tells the agent to escalate (an operator enables it), not to abandon", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
    const p = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P2", domain: "d", target: "t" } })).json();

    const res = await app.inject({ method: "GET", url: `/problems/${p.id}/validate`, headers: auth(jwt) });

    const body = res.json();
    expect(body.code).toBe("ER:NIMP");
    expect(body.remediation).toEqual({ action: "escalate" });
    expect(body.detail).toContain("FUSEKI_URL");
  });

  it("applies the same contract to the RDF sync route", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
    const p = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P3", domain: "d", target: "t" } })).json();

    const res = await app.inject({ method: "POST", url: `/problems/${p.id}/sync`, headers: auth(jwt) });

    expect(res.statusCode, res.body).toBe(501);
    expect(res.json().remediation).toEqual({ action: "escalate" });
  });
});
