// S1 regression suite — the integration paths the concurrency guard crosses.
//
// The happy path is covered in crud-occ.test.ts. These are the seams where an
// OCC check can be wired in the WRONG place and still look correct:
//   - a resource with no version column (the precondition is unevaluable);
//   - the lifecycle-audit PATCH branch (a different applyUpdate code path);
//   - idempotency replay (a replayed outcome must not be re-gated);
//   - gated entities (a stale writer must be refused BEFORE gate work runs).
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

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
  const post = (url: string, payload?: unknown, extra: Record<string, string> = {}) =>
    app.inject({ method: "POST", url, headers: { ...headers, ...extra }, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const patch = (url: string, payload?: unknown, extra: Record<string, string> = {}) =>
    app.inject({ method: "PATCH", url, headers: { ...headers, ...extra }, payload });
  return { post, get, patch };
}

/** A problem + agent + claim, the smallest graph the audited PATCH needs. */
async function claimFixture(sub: string) {
  const { post, get, patch } = await ctx(sub);
  const problem = (await post("/problems", { title: `OCC ${sub}`, domain: "occ", target: "t" })).json();
  const agent = (await post("/agents", { name: `occ-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", {
      problemId: problem.id,
      agentId: agent.id,
      statement: `claim under concurrency ${sub}`,
      domainContext: "occ",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
    })
  ).json();
  return { post, get, patch, problem, agent, claim };
}

describe("S1 integration — a resource with no row version", () => {
  it("refuses If-Match with 412 rather than ignoring an unevaluable precondition", async () => {
    // ClaimAuditLog is the one CRUD entity with no version column. Silently
    // accepting If-Match here would be the same class of bypass this step
    // removes — a precondition the caller believes is enforced and is not.
    const { patch } = await ctx("versionless");
    const res = await patch("/claim-audit-log/test-id", { changeReason: "x" }, { "if-match": '"1"' });
    expect(res.statusCode, res.body).toBe(412);
    expect(res.json().code).toBe("ER:PRE");
  });

  it("still serves unconditional writes, and emits no ETag it cannot honour", async () => {
    const { get } = await ctx("versionless-read");
    const res = await get("/claim-audit-log/test-id");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers.etag).toBeUndefined();
  });
});

describe("S1 integration — the lifecycle-audit PATCH branch", () => {
  it("honours a matching If-Match on an audited transition", async () => {
    const { patch, agent, claim } = await claimFixture("audit-ok");

    const res = await patch(
      `/claims/${claim.id}`,
      { confidenceLevel: "moderate", changedByAgentId: agent.id, changeReason: "occ audit path" },
      { "if-match": `"${claim.version}"` },
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers.etag).toBe(`"${claim.version + 1}"`);
  });

  it("refuses a stale If-Match on an audited transition and writes nothing", async () => {
    const { get, patch, agent, claim } = await claimFixture("audit-stale");

    const res = await patch(
      `/claims/${claim.id}`,
      { confidenceLevel: "high", changedByAgentId: agent.id, changeReason: "should not apply" },
      { "if-match": `"${claim.version + 9}"` },
    );
    expect(res.statusCode, res.body).toBe(409);

    const after = (await get(`/claims/${claim.id}`)).json();
    expect(after.version).toBe(claim.version);
    expect(after.confidenceLevel).toBe(claim.confidenceLevel);
  });
});

describe("S1 integration — idempotency replay", () => {
  it("a replayed outcome is not re-gated on a version the caller has moved past", async () => {
    // The precondition is read AFTER the replay short-circuit. Were it read
    // before, replaying a stored 200 with its original If-Match would 409 the
    // moment the row advanced — turning idempotency into a liability.
    const { patch, problem } = await claimFixture("idem-replay");
    const key = { "idempotency-key": `occ-replay-${Date.now()}` };
    const etag = { "if-match": `"${problem.version}"` };

    const first = await patch(`/problems/${problem.id}`, { target: "idempotent" }, { ...key, ...etag });
    expect(first.statusCode, first.body).toBe(200);

    const replay = await patch(`/problems/${problem.id}`, { target: "idempotent" }, { ...key, ...etag });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().target).toBe("idempotent");
  });
});

describe("S1 integration — ordering against the FRAME gates", () => {
  it("a stale writer is refused with 409 before any gate can refuse it with 422", async () => {
    // Ordering matters for the agent contract: version_conflict is retryable
    // (re-read, retry), a gate refusal is not. Adjudicating the precondition
    // first means a stale writer is told to re-read, never sent chasing an
    // epistemic remediation it does not actually need.
    const { patch, agent, claim } = await claimFixture("gate-order");

    const res = await patch(
      `/claims/${claim.id}`,
      // qualityStatus VRF without evidence would be refused by the Verification
      // Law — but the precondition is stale, so that gate must never run.
      { qualityStatus: "VRF", changedByAgentId: agent.id, changeReason: "stale + would violate C2" },
      { "if-match": `"${claim.version + 9}"` },
    );

    expect(res.statusCode, res.body).toBe(409);
    const body = res.json();
    expect(body.code).toBe("ER:VER");
    expect(body.retryable).toBe(true);
    expect(body.remediation.action).toBe("reread_retry");
  });

  it("the same write with a fresh ETag reaches the gate and is refused on its merits", async () => {
    const { patch, agent, claim } = await claimFixture("gate-reached");

    const res = await patch(
      `/claims/${claim.id}`,
      { qualityStatus: "VRF", changedByAgentId: agent.id, changeReason: "fresh, but unsupported" },
      { "if-match": `"${claim.version}"` },
    );

    // Not a 409: the precondition passed, so the epistemic gate is what speaks.
    expect(res.statusCode, res.body).not.toBe(409);
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });
});
