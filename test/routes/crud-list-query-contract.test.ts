// The uniform frame_core list surface must HONOUR the query it accepts, and
// REFUSE the query it does not.
//
// Field report (frame-research-lab, 2026-08-13): `GET /obstructions?problem_id=X`
// returned every obstruction in the tenant — for a real id, for another
// problem's id, and for a garbage uuid alike. The handler read only
// `limit`/`offset` and dropped everything else, so a problem-scoped read
// silently answered with tenant-wide rows and a reader concluded that another
// problem's records were misfiled under theirs. `limit` was likewise clamped in
// silence while the published contract declares `maximum: 200`.
//
// Both are the same defect: input accepted, documented, and then ignored.
// A filter that cannot be applied must fail loudly, never narrow nothing.
import { beforeEach, describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({
    tenant_id: "test-tenant_id",
    role: "researcher",
    roles: ["researcher", "admin"],
  });
  return { app, jwt };
}

async function post(app: any, jwt: string, url: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: "POST", url, headers: auth(jwt), payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

async function problemWithObstruction(app: any, jwt: string, title: string) {
  const problem = await post(app, jwt, "/problems", {
    title,
    domain: "combinatorics",
    target: `target for ${title}`,
  });
  const obstruction = await post(app, jwt, "/obstructions", {
    problemId: problem.id,
    kind: "Combinatorial",
    description: `blocking obstruction for ${title}`,
    formalStatement: `no construction reaches ${title}`,
    severity: "Blocking",
    blocks: [],
  });
  return { problem, obstruction };
}

describe("CRUD list — problem_id filter is applied, not dropped", () => {
  it("narrows the page to the requested problem", async () => {
    const { app, jwt } = await ctx();
    const a = await problemWithObstruction(app, jwt, "H(668) filter A");
    const b = await problemWithObstruction(app, jwt, "H(668) filter B");

    const res = await app.inject({
      method: "GET",
      url: `/obstructions?problem_id=${a.problem.id}`,
      headers: auth(jwt),
    });
    expect(res.statusCode, res.body).toBe(200);
    const ids = res.json().items.map((o: { id: string }) => o.id);
    expect(ids).toContain(a.obstruction.id);
    expect(ids).not.toContain(b.obstruction.id);
    expect(
      res.json().items.every((o: { problemId: string }) => o.problemId === a.problem.id),
    ).toBe(true);
  });

  it("returns an EMPTY page for a problem id that owns nothing", async () => {
    // The reported failure in one line: an unknown id must not answer with
    // every row in the tenant.
    const { app, jwt } = await ctx();
    await problemWithObstruction(app, jwt, "H(668) empty-page guard");

    const res = await app.inject({
      method: "GET",
      url: "/obstructions?problem_id=deadbeef-dead-dead-dead-deaddeaddead",
      headers: auth(jwt),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().items).toEqual([]);
  });

  it("ANDs the problem filter with tenant isolation rather than replacing it", async () => {
    // A filter must never widen scope. Another tenant naming this problem's id
    // gets nothing back, not the owning tenant's rows.
    const { app, jwt } = await ctx();
    const { signTestJwt } = await getRouteHarness();
    const a = await problemWithObstruction(app, jwt, "H(668) tenant scoping");

    const foreignJwt = await signTestJwt({
      sub: "foreign-subject",
      tenant_id: "other-tenant_id",
      role: "researcher",
      roles: ["researcher"],
    });
    const other = await app.inject({
      method: "GET",
      url: `/obstructions?problem_id=${a.problem.id}`,
      headers: { "x-tenant": "tenant-B", authorization: "Bearer " + foreignJwt },
    });
    expect(other.statusCode, other.body).toBe(200);
    expect(other.json().items).toEqual([]);
  });

  it("rejects problem_id on a resource that has no problemId column", async () => {
    // /agents is tenant-scoped, not problem-scoped. Accepting the filter here
    // and ignoring it is the same silent lie in a different place.
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "GET",
      url: "/agents?problem_id=deadbeef-dead-dead-dead-deaddeaddead",
      headers: auth(jwt),
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().code).toBe("ER:VAL");
  });
});

describe("CRUD list — undeclared query parameters are refused", () => {
  it("rejects a camelCase problemId instead of silently ignoring it", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "GET",
      url: "/obstructions?problemId=deadbeef-dead-dead-dead-deaddeaddead",
      headers: auth(jwt),
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.body).toContain("problemId");
  });

  it("rejects an unknown parameter", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "GET",
      url: "/obstructions?bogus=1",
      headers: auth(jwt),
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.body).toContain("bogus");
  });
});

describe("CRUD list — limit and offset are validated, not clamped in silence", () => {
  it("rejects a limit above the documented maximum", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "GET",
      url: "/obstructions?limit=500",
      headers: auth(jwt),
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().code).toBe("ER:VAL");
  });

  it("rejects a non-positive limit and a negative offset", async () => {
    const { app, jwt } = await ctx();
    const zero = await app.inject({ method: "GET", url: "/obstructions?limit=0", headers: auth(jwt) });
    expect(zero.statusCode, zero.body).toBe(422);
    const negative = await app.inject({ method: "GET", url: "/obstructions?offset=-1", headers: auth(jwt) });
    expect(negative.statusCode, negative.body).toBe(422);
  });

  it("rejects a non-numeric limit rather than falling back to the default", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({ method: "GET", url: "/obstructions?limit=abc", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(422);
  });

  it("still accepts the documented range", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "GET",
      url: "/obstructions?limit=200&offset=0",
      headers: auth(jwt),
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("CRUD list — the served OpenAPI declares what the handler honours", () => {
  it("documents problem_id on problem-scoped resources and omits it elsewhere", async () => {
    await getRouteHarness();
    const { openapi } = await import("../../src/generated/openapi.js");
    const paths = openapi.paths as Record<string, any>;

    const names = (path: string): string[] =>
      (paths[path]?.get?.parameters ?? []).map((p: { name: string }) => p.name);

    expect(names("/obstructions")).toContain("problem_id");
    expect(names("/claims")).toContain("problem_id");
    expect(names("/agents")).not.toContain("problem_id");
    expect(names("/obstructions")).toEqual(expect.arrayContaining(["limit", "offset"]));
  });
});
