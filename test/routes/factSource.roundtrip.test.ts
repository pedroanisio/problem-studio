// Integration tests for the spec-extension Fact and Source endpoints:
// create -> get -> list roundtrip, plus 404 on unknown id. Verifies the new
// HTTP surface actually persists and reads back (PALS's LAW).
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const problem = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })).json();
  return { app, jwt, problem };
}

describe("Fact endpoints (spec extension)", () => {
  it("create -> get -> list roundtrip", async () => {
    const { app, jwt, problem } = await ctx();
    const created = await app.inject({
      method: "POST",
      url: "/facts",
      headers: auth(jwt),
      payload: { problemId: problem.id, kind: "empirical", statement: "2+2=4", domainContext: "arithmetic" },
    });
    expect(created.statusCode, created.body).toBe(201);
    const fact = created.json();
    expect(fact.id).toBeTruthy();
    expect(fact.kind).toBe("empirical");
    expect(fact.version).toBe(1);

    const got = await app.inject({ method: "GET", url: `/facts/${fact.id}`, headers: auth(jwt) });
    expect(got.statusCode, got.body).toBe(200);
    expect(got.json().statement).toBe("2+2=4");

    const list = await app.inject({ method: "GET", url: `/problems/${problem.id}/facts`, headers: auth(jwt) });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().items.some((f: { id: string }) => f.id === fact.id)).toBe(true);
  });

  it("404 for an unknown fact id", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({ method: "GET", url: "/facts/nope", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it("422 when required fields are missing", async () => {
    const { app, jwt, problem } = await ctx();
    const res = await app.inject({ method: "POST", url: "/facts", headers: auth(jwt), payload: { problemId: problem.id } });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().title).toBe("validation_failed");
  });
});

describe("Source endpoints (spec extension)", () => {
  it("create -> get -> list roundtrip (Source has no version field)", async () => {
    const { app, jwt, problem } = await ctx();
    const created = await app.inject({
      method: "POST",
      url: "/sources",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        kind: "peer_reviewed_paper",
        citation: "Doe, A. (2020). On X. J. Things 1, 1-10.",
        reliability: "authoritative",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const source = created.json();
    expect(source.id).toBeTruthy();
    expect(source.reliability).toBe("authoritative");
    expect(source.version).toBeUndefined(); // Source has no version column

    const got = await app.inject({ method: "GET", url: `/sources/${source.id}`, headers: auth(jwt) });
    expect(got.statusCode, got.body).toBe(200);
    expect(got.json().kind).toBe("peer_reviewed_paper");

    const list = await app.inject({ method: "GET", url: `/problems/${problem.id}/sources`, headers: auth(jwt) });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().items.some((x: { id: string }) => x.id === source.id)).toBe(true);
  });
});
