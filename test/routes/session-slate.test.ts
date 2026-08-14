// ADR-0007 Phase 1 (FRAME-VISION clean-slate rule): session dispositions are
// ORTHOGONAL to epistemic state. A session may accept or contest any claim;
// neither touches the claim's own quality/lifecycle state — only evidence does.
// The slate read-model presents the inherited record with this session's
// dispositions, defaulting 'unreviewed'.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });

  const problem = (await post("/problems", { title: `Slate ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `slate-agent-${sub}`, type: "ai_model" })).json();
  const mkClaim = async (n: number) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement: `slate claim ${n} for ${sub}`,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  const claimA = await mkClaim(1);
  const claimB = await mkClaim(2);
  const session = (
    await post("/frame-sessions", {
      problemId: problem.id,
      agentId: agent.id,
      formalizationLevel: "FL-2",
      startedAt: new Date().toISOString(),
    })
  ).json();
  return { post, get, problem, agent, claimA, claimB, session };
}

describe("session slate (clean-slate session start)", () => {
  it("presents every claim of the session's problem with disposition defaulting to 'unreviewed'", async () => {
    const { get, session, claimA, claimB } = await ctx("default");
    const res = await get(`/frame-sessions/${session.id}/slate`);
    expect(res.statusCode, res.body).toBe(200);
    const slate = res.json();
    expect(slate.frameSessionId).toBe(session.id);
    expect(slate.problemId).toBe(session.problemId);
    const ids = slate.claims.map((c: { claimId: string }) => c.claimId).sort();
    expect(ids).toEqual([claimA.id, claimB.id].sort());
    for (const row of slate.claims) {
      expect(row.sessionDisposition).toBe("unreviewed");
      expect(row.qualityStatus).toBeDefined();
      expect(row.lifecycleStatus).toBeDefined();
    }
  });

  it("contesting records the disposition + rationale WITHOUT touching the claim's epistemic state", async () => {
    const { post, get, session, claimA } = await ctx("contest");
    const before = (await get(`/claims/${claimA.id}`)).json();

    const created = await post("/session-assessments", {
      frameSessionId: session.id,
      claimId: claimA.id,
      disposition: "contested",
      rationale: "verifier version drifted; reopen",
    });
    expect(created.statusCode, created.body).toBe(201);

    const after = (await get(`/claims/${claimA.id}`)).json();
    expect(after.qualityStatus).toBe(before.qualityStatus);
    expect(after.lifecycleStatus).toBe(before.lifecycleStatus);
    expect(after.version).toBe(before.version);

    const slate = (await get(`/frame-sessions/${session.id}/slate`)).json();
    const row = slate.claims.find((c: { claimId: string }) => c.claimId === claimA.id);
    expect(row.sessionDisposition).toBe("contested");
    expect(row.dispositionRationale).toBe("verifier version drifted; reopen");
  });

  it("dispositions are per-session: a second session sees its own slate as unreviewed", async () => {
    const { post, get, problem, agent, session, claimA } = await ctx("persession");
    await post("/session-assessments", { frameSessionId: session.id, claimId: claimA.id, disposition: "accepted" });
    const second = (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt: new Date().toISOString(),
      })
    ).json();
    const slate = (await get(`/frame-sessions/${second.id}/slate`)).json();
    const row = slate.claims.find((c: { claimId: string }) => c.claimId === claimA.id);
    expect(row.sessionDisposition).toBe("unreviewed");
  });

  it("one disposition per (session, claim): a duplicate assessment is refused", async () => {
    const { post, session, claimA } = await ctx("unique");
    const first = await post("/session-assessments", { frameSessionId: session.id, claimId: claimA.id, disposition: "accepted" });
    expect(first.statusCode, first.body).toBe(201);
    const dup = await post("/session-assessments", { frameSessionId: session.id, claimId: claimA.id, disposition: "contested" });
    expect([409, 422]).toContain(dup.statusCode);
  });

  it("slate 404s for an unknown session; assessments enforce STRICT references", async () => {
    const { post, get, claimA } = await ctx("refs");
    expect((await get("/frame-sessions/nope/slate")).statusCode).toBe(404);
    const bad = await post("/session-assessments", { frameSessionId: "nope", claimId: claimA.id, disposition: "accepted" });
    expect([404, 422]).toContain(bad.statusCode);
  });

  it("slate rows carry no null-valued keys (published serialization contract)", async () => {
    const { get, session } = await ctx("nonull");
    const slate = (await get(`/frame-sessions/${session.id}/slate`)).json();
    for (const row of slate.claims) {
      for (const [k, v] of Object.entries(row)) {
        expect(v, `${k} must not be null`).not.toBeNull();
      }
    }
  });
});
