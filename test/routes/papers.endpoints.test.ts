// HTTP transport for the paper read/write paths: GET /problems/:id/paper (compose
// → academic-paper doc) and POST /problems/:id/import (ingest a structured doc →
// persist). Verifies behavior end-to-end through the real middleware chain.
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { validateAcademicPaper } from "../../scripts/validate-academic-paper.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx(role = "researcher", roles = ["researcher", "admin"]) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role, roles });
  return { app, jwt };
}

async function problemWithClaims(app: any, jwt: string) {
  const problem = (
    await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "GR", domain: "physics", target: "explain" } })
  ).json();
  for (const c of [
    { statement: "Light bends near mass.", kind: "hypothesis", falsifier: "a concrete counterexample would refute this", confidenceLevel: "high" },
    { statement: "Time dilates at speed.", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "moderate" },
  ]) {
    await app.inject({ method: "POST", url: "/claims", headers: auth(jwt), payload: { problemId: problem.id, agentId: "agent-1", domainContext: "physics", ...c } });
  }
  return problem;
}

describe("paper endpoints (read/write transport)", () => {
  it("GET /problems/:id/paper composes a valid academic-paper document", async () => {
    const { app, jwt } = await ctx();
    const problem = await problemWithClaims(app, jwt);
    const res = await app.inject({ method: "GET", url: `/problems/${problem.id}/paper`, headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(200);
    const { paper, dropped } = res.json();
    expect(Array.isArray(dropped)).toBe(true);
    expect(validateAcademicPaper(paper).ok).toBe(true);
    expect(paper.claims.length).toBe(2);
    expect(paper.paper.id).toBe(`paper-${problem.id.toLowerCase()}`); // doc.paper is the metadata object
  });

  it("GET paper returns 404 for an unknown problem", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({ method: "GET", url: "/problems/does-not-exist/paper", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().title).toBe("not_found");
  });

  it("POST /problems/:id/import ingests a structured doc and persists it", async () => {
    const { app, jwt } = await ctx();
    const problem = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "Host", domain: "physics", target: "t" } })).json();
    const doc = {
      paper: { id: "paper-src", title: "Source", keywords: ["physics"] },
      claims: [{ id: "claim-imported-x", kind: "empirical", falsifier: "a concrete counterexample would refute this", statement: "An imported claim.", confidence: { level: "high" } }],
      works: [{ id: "work-src-x", kind: "book", title: "Src Book" }],
    };
    const res = await app.inject({ method: "POST", url: `/problems/${problem.id}/import`, headers: auth(jwt), payload: doc });
    expect(res.statusCode, res.body).toBe(201);
    const { imported, skipped } = res.json();
    expect(imported.claims).toBe(1);
    expect(imported.works).toBe(1);
    expect(Array.isArray(skipped)).toBe(true);
    // verify persistence: the imported claim shows up in the problem's composed paper
    const paper = (await app.inject({ method: "GET", url: `/problems/${problem.id}/paper`, headers: auth(jwt) })).json().paper;
    expect(paper.claims.some((c: any) => c.statement === "An imported claim.")).toBe(true);
  });

  it("import rejects a body without a paper (422) and an unknown problem (404)", async () => {
    const { app, jwt } = await ctx();
    const noPaper = await app.inject({ method: "POST", url: "/problems/whatever/import", headers: auth(jwt), payload: { claims: [] } });
    expect(noPaper.statusCode, noPaper.body).toBe(422);
    const unknown = await app.inject({ method: "POST", url: "/problems/missing/import", headers: auth(jwt), payload: { paper: { id: "paper-x", title: "X" } } });
    expect(unknown.statusCode, unknown.body).toBe(404);
  });

  it("RBAC: a viewer may export but not import", async () => {
    const { app, jwt } = await ctx();
    const problem = await problemWithClaims(app, jwt);
    const viewer = await ctx("viewer", ["viewer"]);
    const exp = await viewer.app.inject({ method: "GET", url: `/problems/${problem.id}/paper`, headers: auth(viewer.jwt) });
    expect(exp.statusCode, exp.body).toBe(200);
    const imp = await viewer.app.inject({ method: "POST", url: `/problems/${problem.id}/import`, headers: auth(viewer.jwt), payload: { paper: { id: "paper-x", title: "X" } } });
    expect(imp.statusCode, imp.body).toBe(403);
  });
});
