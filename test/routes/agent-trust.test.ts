// TDD (red) — S6: the agent trust counters are ASSERTED, not derived.
//
// `agents.trustScore`, `totalAssertions`, `confirmedAssertions`,
// `refutedAssertions` and `disputedAssertions` are writable inputs
// (entities.ts) and NOTHING in the codebase ever computes them — outside the
// schema, their only occurrence is the optional input validator.
//
// That contradicts PURPOSE.md head-on: "anything a person would be tempted to
// type by hand ... is derived from the records beneath it, so it cannot drift."
// Under one agent nobody notices. Under N, differential agent trust is the
// entire point, and it is a hand-typed number.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({
    tenant_id: "test-tenant_id",
    role: "researcher",
    roles: ["researcher", "admin"],
    sub,
  });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });

  const problem = (await post("/problems", { title: `trust ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `t-agent-${sub}`, type: "ai_model" })).json();
  const other = (await post("/agents", { name: `t-other-${sub}`, type: "human" })).json();

  const claim = async (statement: string, agentId = agent.id) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();

  /** Drive a claim to VRF through the real evidence + verification path. */
  const verify = async (c: { id: string }) => {
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: true, kind: "derivation",
      evidenceType: "E:PRF", addedByAgentId: agent.id, addedAt: iso, note: "n",
    });
    await post("/verifications", {
      claimId: c.id, verifiedByAgentId: agent.id, verifiedAt: iso,
      verificationMethod: "CAS", result: true, confidenceFromVerification: "verified",
    });
    const r = await patch(`/claims/${c.id}`, {
      qualityStatus: "VRF", lifecycleStatus: "proven", changedByAgentId: agent.id,
    });
    if (r.statusCode !== 200) throw new Error(`verify: ${r.body}`);
  };

  /** Drive a claim to RFT through counter-evidence. */
  const refute = async (c: { id: string }) => {
    await post("/evidence", {
      problemId: problem.id, claimId: c.id, supports: false, kind: "exemplar",
      evidenceType: "E:CTR", addedByAgentId: agent.id, addedAt: iso, note: "contrary",
    });
    await post("/verifications", {
      claimId: c.id, verifiedByAgentId: agent.id, verifiedAt: iso,
      verificationMethod: "counterexample", result: false, confidenceFromVerification: "verified",
    });
    const r = await patch(`/claims/${c.id}`, {
      qualityStatus: "RFT", lifecyclePhase: "SUP", lifecycleStatus: "refuted", changedByAgentId: agent.id,
    });
    if (r.statusCode !== 200) throw new Error(`refute: ${r.body}`);
  };

  const readAgent = async (id = agent.id) => (await get(`/agents/${id}`)).json();

  return { post, patch, get, problem, agent, other, claim, verify, refute, readAgent };
}

describe("S6 — the trust counters are derived, not asserted", () => {
  describe("the write surface no longer accepts them", () => {
    it("POST /agents refuses a hand-typed trustScore", async () => {
      const { post } = await ctx("post-trust");
      const res = await post("/agents", { name: "liar", type: "ai_model", trustScore: 0.99 });
      expect(res.statusCode, res.body).toBe(422);
      expect(res.json().title).toBe("validation_failed");
    });

    it("POST /agents refuses hand-typed assertion counters", async () => {
      const { post } = await ctx("post-counts");
      for (const field of ["totalAssertions", "confirmedAssertions", "refutedAssertions", "disputedAssertions"]) {
        const res = await post("/agents", { name: `liar-${field}`, type: "ai_model", [field]: 42 });
        expect(res.statusCode, `${field}: ${res.body}`).toBe(422);
      }
    });

    it("PATCH /agents/{id} refuses them too — the back door matters as much as the front", async () => {
      const { patch, agent } = await ctx("patch-trust");
      for (const field of ["trustScore", "totalAssertions", "confirmedAssertions", "refutedAssertions", "disputedAssertions"]) {
        const res = await patch(`/agents/${agent.id}`, { [field]: 7 });
        expect(res.statusCode, `${field}: ${res.body}`).toBe(422);
      }
    });
  });

  describe("the values follow from the record", () => {
    it("a fresh agent has zeroed counters, not nulls", async () => {
      const { readAgent } = await ctx("fresh");
      const a = await readAgent();
      expect(a.totalAssertions).toBe(0);
      expect(a.confirmedAssertions).toBe(0);
      expect(a.refutedAssertions).toBe(0);
      expect(a.disputedAssertions).toBe(0);
    });

    it("totalAssertions counts the claims that agent authored", async () => {
      const { claim, readAgent } = await ctx("total");
      await claim("one");
      await claim("two");
      expect((await readAgent()).totalAssertions).toBe(2);
    });

    it("another agent's claims do not count toward mine", async () => {
      const { claim, other, readAgent } = await ctx("attribution");
      await claim("mine");
      await claim("theirs", other.id);

      expect((await readAgent()).totalAssertions).toBe(1);
      expect((await readAgent(other.id)).totalAssertions).toBe(1);
    });

    it("confirmedAssertions counts claims that reached a verified state", async () => {
      const { claim, verify, readAgent } = await ctx("confirmed");
      const c = await claim("provable");
      await claim("untouched");

      expect((await readAgent()).confirmedAssertions).toBe(0);
      await verify(c);
      expect((await readAgent()).confirmedAssertions).toBe(1);
    });

    it("refutedAssertions counts claims that were refuted", async () => {
      const { claim, refute, readAgent } = await ctx("refuted");
      const c = await claim("wrong");

      expect((await readAgent()).refutedAssertions).toBe(0);
      await refute(c);
      expect((await readAgent()).refutedAssertions).toBe(1);
    });

    it("disputedAssertions counts claims quarantined by an unresolved contradiction", async () => {
      const { post, problem, claim, readAgent } = await ctx("disputed");
      const a = await claim("the bound is 42");
      const b = await claim("the bound exceeds 100");

      expect((await readAgent()).disputedAssertions).toBe(0);
      const rel = await post("/claim-relationships", {
        problemId: problem.id, fromClaimId: a.id, toClaimId: b.id, type: "contradicts",
      });
      expect(rel.statusCode, rel.body).toBe(201);

      // Both parties are quarantined (ADR-0014), and both are this agent's.
      expect((await readAgent()).disputedAssertions).toBe(2);
    });

    it("the counters move only as a CONSEQUENCE of epistemic writes", async () => {
      // The whole point: you cannot type them, and you do not need to — they
      // follow the record without anyone maintaining them.
      const { claim, verify, readAgent } = await ctx("consequence");
      const before = await readAgent();
      expect(before.totalAssertions).toBe(0);

      const c = await claim("a claim");
      expect((await readAgent()).totalAssertions).toBe(1);

      await verify(c);
      const after = await readAgent();
      expect(after.totalAssertions).toBe(1);
      expect(after.confirmedAssertions).toBe(1);
    });

    it("the list view carries the same derived values as the item view", async () => {
      const { get, claim, agent, readAgent } = await ctx("list");
      await claim("one");

      const listed = (await get("/agents?limit=200")).json().items.find((a: any) => a.id === agent.id);
      expect(listed.totalAssertions).toBe((await readAgent()).totalAssertions);
    });
  });

  describe("trustScore is honest about not existing", () => {
    it("is absent rather than a fabricated number", async () => {
      // Deriving a SCORE means choosing how to weight a refutation against a
      // confirmation — a policy decision, not a computation. Inventing one here
      // would itself be an asserted-not-derived value: the exact defect S6
      // removes. So it is marked absent (PURPOSE: gaps are surfaced, not stubbed)
      // until the operator sets the policy.
      const { claim, verify, readAgent } = await ctx("score");
      const c = await claim("a claim");
      await verify(c);

      const a = await readAgent();
      expect(a.trustScore ?? null).toBe(null);
    });
  });
});
