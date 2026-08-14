// TDD (red) — ADR-0014: merging maps (VISION v2). Union by content hash,
// provenance preserved, merged claims arrive unreviewed, conflict checks run
// at merge, inputs preserved.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { outboxEvents } from "../_helpers/outbox.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const agent = (await post("/agents", { name: `m-agent-${sub}`, type: "ai_model" })).json();
  const problem = async (title: string) => (await post("/problems", { title, domain: "meta", target: "t" })).json();
  const claim = async (problemId: string, statement: string, extra: Record<string, unknown> = {}) =>
    (
      await post("/claims", {
        problemId, agentId: agent.id, statement, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this",
        falsifier: "exhibit a concrete counterexample input", ...extra,
      })
    ).json();
  return { post, get, agent, problem, claim };
}

describe("problem merge (ADR-0014)", () => {
  it("unions by content hash: new claims copy with provenance, duplicates dedup; inputs preserved", async () => {
    const { post, get, problem, claim } = await ctx("union");
    const target = await problem("target map");
    const source = await problem("source map");
    await claim(target.id, "shared discovery statement");
    await claim(source.id, "shared discovery statement");
    const unique = await claim(source.id, "only in the source map");

    const res = await post(`/problems/${target.id}/merge`, { fromProblemId: source.id });
    expect(res.statusCode, res.body).toBe(200);
    const report = res.json();
    expect(report.merged).toBe(1);
    expect(report.deduplicated).toBe(1);

    const targetClaims = (await get(`/claims?problem_id=${target.id}`)).json();
    const rows: Array<Record<string, unknown>> = targetClaims.items ?? targetClaims;
    const copied = rows.find((c) => c["statement"] === "only in the source map");
    expect(copied).toBeDefined();
    expect(String(copied!["provenanceSourceLabel"])).toContain(source.id);
    expect(copied!["id"]).not.toBe(unique.id);

    const sourceClaims = (await get(`/claims?problem_id=${source.id}`)).json();
    const sourceRows: Array<Record<string, unknown>> = sourceClaims.items ?? sourceClaims;
    expect(sourceRows.length).toBe(2); // inputs preserved
    expect((await outboxEvents("ProblemsMerged")).length).toBeGreaterThan(0);
  });

  it("conflict checks run at merge: subject-key collisions with differing objects are reported", async () => {
    const { post, problem, claim } = await ctx("conflict");
    const target = await problem("target");
    const source = await problem("source");
    await claim(target.id, "bound is small", { subject: "bound", predicate: "magnitude", object: "small" });
    await claim(source.id, "bound is huge", { subject: "bound", predicate: "magnitude", object: "huge" });
    const report = (await post(`/problems/${target.id}/merge`, { fromProblemId: source.id })).json();
    expect(report.potentialConflicts).toHaveLength(1);
  });

  it("404s on an unknown source; refuses merging a problem into itself", async () => {
    const { post, problem } = await ctx("edges");
    const target = await problem("t");
    expect((await post(`/problems/${target.id}/merge`, { fromProblemId: "nope" })).statusCode).toBe(404);
    expect((await post(`/problems/${target.id}/merge`, { fromProblemId: target.id })).statusCode).toBe(422);
  });
});
