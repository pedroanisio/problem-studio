// Integration test for the hand-added data layer: every create command must
// persist a row that the corresponding query command can read back. This is
// the verification layer PALS's LAW requires — the create handlers' 201 is
// treated as untrusted until a subsequent GET proves the row exists.
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

describe("data-layer persistence roundtrip", () => {
  it("Problem: POST /problems persists and GET /problems/:id reads back", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });

    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "RT Problem", domain: "combinatorics", target: "exists?" },
    });
    expect(created.statusCode, created.body).toBe(201);
    const problem = created.json();
    expect(problem.id).toBeTruthy();
    expect(problem.title).toBe("RT Problem");
    expect(problem.version).toBe(1);

    const fetched = await app.inject({ method: "GET", url: "/problems/" + problem.id, headers: auth(jwt) });
    expect(fetched.statusCode, fetched.body).toBe(200);
    expect(fetched.json().id).toBe(problem.id);
    expect(fetched.json().domain).toBe("combinatorics");
  });

  it("Studio + Claim: persist under a problem and appear in list queries", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });

    const problem = (await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Parent", domain: "d", target: "t" },
    })).json();

    const studio = await app.inject({
      method: "POST",
      url: "/studios",
      headers: auth(jwt),
      payload: { problemId: problem.id, name: "S1", goal: "g" },
    });
    expect(studio.statusCode, studio.body).toBe(201);
    expect(studio.json().status).toBe("active"); // default applied

    const claim = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: { problemId: problem.id, agentId: "agent-1", statement: "C1", domainContext: "dc", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "low" },
    });
    expect(claim.statusCode, claim.body).toBe(201);
    expect(claim.json().lifecycleStatus).toBe("asserted"); // frame_core default applied

    const studios = await app.inject({ method: "GET", url: "/problems/" + problem.id + "/studios", headers: auth(jwt) });
    expect(studios.statusCode, studios.body).toBe(200);
    expect(studios.json().items.some((s: { id: string }) => s.id === studio.json().id)).toBe(true);

    const claims = await app.inject({ method: "GET", url: "/problems/" + problem.id + "/claims", headers: auth(jwt) });
    expect(claims.statusCode, claims.body).toBe(200);
    expect(claims.json().items.some((c: { id: string }) => c.id === claim.json().id)).toBe(true);
  });

  it("GET /problems/:id returns 404 (not 500) for an unknown id", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
    const res = await app.inject({ method: "GET", url: "/problems/does-not-exist-xyz", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });
});
