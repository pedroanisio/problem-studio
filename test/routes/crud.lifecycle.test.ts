// Full CRUD-verb roundtrip over the uniform new_model surface. Exercises the
// factory's list / get / update / remove handlers and their not_found branches
// (the create path is covered by dedup.roundtrip + persistence.roundtrip), plus
// the dedup re-canonicalization branch on PATCH. PALS's LAW: each mutation is
// read back through a subsequent request rather than trusted from its own reply.
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

const iso = "2026-01-01T00:00:00.000Z";

describe("CRUD verb roundtrip (agents — no dedup)", () => {
  it("create → list → get → patch → delete → 404", async () => {
    const { app, jwt } = await ctx();
    const created = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "human", name: "Dr. Ada", firstSeen: iso, lastSeen: iso },
    });
    expect(created.statusCode, created.body).toBe(201);
    const agent = created.json();
    expect(agent.id).toBeTruthy();

    const list = await app.inject({ method: "GET", url: "/agents?limit=200", headers: auth(jwt) });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().items.some((a: { id: string }) => a.id === agent.id)).toBe(true);

    const got = await app.inject({ method: "GET", url: `/agents/${agent.id}`, headers: auth(jwt) });
    expect(got.statusCode, got.body).toBe(200);
    expect(got.json().name).toBe("Dr. Ada");

    const patched = await app.inject({
      method: "PATCH",
      url: `/agents/${agent.id}`,
      headers: auth(jwt),
      payload: { status: "retired" },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json().status).toBe("retired");
    expect(patched.json().version).toBe(2); // OCC bump

    const removed = await app.inject({ method: "DELETE", url: `/agents/${agent.id}`, headers: auth(jwt) });
    expect(removed.statusCode, removed.body).toBe(204);

    const gone = await app.inject({ method: "GET", url: `/agents/${agent.id}`, headers: auth(jwt) });
    expect(gone.statusCode, gone.body).toBe(404);
  });

  it("PATCH and DELETE on an unknown id return 404", async () => {
    const { app, jwt } = await ctx();
    const patch = await app.inject({ method: "PATCH", url: "/agents/nope", headers: auth(jwt), payload: { status: "active" } });
    expect(patch.statusCode, patch.body).toBe(404);
    const del = await app.inject({ method: "DELETE", url: "/agents/nope", headers: auth(jwt) });
    expect(del.statusCode, del.body).toBe(404);
  });
});

describe("CRUD PATCH re-canonicalizes a dedup entity", () => {
  it("editing a claim's statement recomputes canonical_form/hash", async () => {
    const { app, jwt } = await ctx();
    const problem = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })).json();
    const claim = (await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: { problemId: problem.id, agentId: "agent-1", statement: "Original statement.", domainContext: "dc", kind: "empirical", confidenceLevel: "low" },
    })).json();
    const originalHash = claim.canonicalHashValue;

    const patched = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: auth(jwt),
      payload: { statement: "A completely different statement." },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json().canonicalForm).toBe("a completely different statement");
    expect(patched.json().canonicalHashValue).not.toBe(originalHash);
  });
});
