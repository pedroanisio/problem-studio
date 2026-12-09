import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx(sub = "crud-factory-branches") {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const del = (url: string) => app.inject({ method: "DELETE", url, headers });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: "CRUD factory branch problem", domain: "d", target: "t" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: "agent-1",
        statement,
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  return { app, jwt, headers, post, patch, del, get, problem, claim };
}

beforeEach(() => __resetRateLimit());

describe("generic CRUD factory branch behavior", () => {
  // Out-of-range pagination was silently clamped (offset=-10 → 0, limit=999 →
  // 200, offset=not-a-number → 0). It is now rejected, for the same reason the
  // ignored problem_id filter was: accepted-then-discarded input misreports
  // what the server did. See test/routes/crud-list-query-contract.test.ts.
  it("reports a next cursor when the page is full and refuses invalid pagination", async () => {
    const { get, post } = await ctx("crud-list");
    await post("/problems", { title: "Second", domain: "d", target: "t" });

    const first = await get("/problems?limit=1&offset=0");
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().items).toHaveLength(1);
    expect(first.json().nextCursor).toBe("1");

    const wide = await get("/problems?limit=200");
    expect(wide.statusCode, wide.body).toBe(200);
    expect(wide.json().items.length).toBeGreaterThan(1);

    for (const bad of ["?limit=1&offset=-10", "?limit=999", "?offset=not-a-number"]) {
      const rejected = await get(`/problems${bad}`);
      expect(rejected.statusCode, rejected.body).toBe(422);
    }
  });

  it("allows non-transition lifecycle updates without an actor but rejects inconsistent claim state", async () => {
    const { claim, patch } = await ctx("crud-claim-state");
    const c = await claim("A stable claim.");

    const sameState = await patch(`/claims/${c.id}`, { lifecycleStatus: "asserted" });
    expect(sameState.statusCode, sameState.body).toBe(200);
    expect(sameState.json()).toMatchObject({ lifecycleStatus: "asserted", qualityStatus: "ASR", lifecyclePhase: "ACT" });

    const illegal = await patch(`/claims/${c.id}`, {
      lifecycleStatus: "proven",
      qualityStatus: "ASR",
      lifecyclePhase: "ACT",
      changedByAgentId: "agent-1",
    });
    expect(illegal.statusCode, illegal.body).toBe(422);
    expect(illegal.json().title).toBe("validation_failed");
  });

  it("reports missing rows inside specialized update transactions", async () => {
    const { patch } = await ctx("crud-missing-specialized-updates");

    const missingClaim = await patch("/claims/no-claim", {
      lifecycleStatus: "proven",
      changedByAgentId: "agent-1",
    });
    expect(missingClaim.statusCode, missingClaim.body).toBe(404);

    const missingRelationship = await patch("/claim-relationships/no-rel", { fromClaimId: "c1" });
    expect(missingRelationship.statusCode, missingRelationship.body).toBe(404);

    const missingProblem = await patch("/problems/no-problem", { problemVerdict: "V:SOL" });
    expect(missingProblem.statusCode, missingProblem.body).toBe(404);
  });

  it("enforces claim DAG acyclicity on create", async () => {
    const { post, problem, claim } = await ctx("crud-dag");
    const a = await claim("A implies B.");
    const b = await claim("B implies A.");

    const first = await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: a.id,
      toClaimId: b.id,
      type: "implies",
    });
    expect(first.statusCode, first.body).toBe(201);

    const cycle = await post("/claim-relationships", {
      problemId: problem.id,
      fromClaimId: b.id,
      toClaimId: a.id,
      type: "implies",
    });
    expect(cycle.statusCode, cycle.body).toBe(422);
    expect(cycle.json().title).toBe("validation_failed");
  });

  it("applies clause defaults, updates clause status through audit rows, and blocks unsupported V:SOL", async () => {
    const { post, patch, get, problem } = await ctx("crud-clauses");

    const unsupportedSolved = await patch(`/problems/${problem.id}`, { problemVerdict: "V:SOL" });
    expect(unsupportedSolved.statusCode, unsupportedSolved.body).toBe(422);

    const clause = await post("/clauses", {
      problemId: problem.id,
      type: "CL:UNV",
      statement: "All critical checks pass.",
    });
    expect(clause.statusCode, clause.body).toBe(201);
    expect(clause.json()).toMatchObject({ status: "CS:UCK", verdictCritical: true });

    const missingUpdate = await post("/clause-status-updates", {
      clauseId: "missing-clause",
      status: "CS:SAT",
      evidence: "E:PRF",
      at: "2026-01-01T00:00:00.000Z",
    });
    expect(missingUpdate.statusCode, missingUpdate.body).toBe(422);
    expect(missingUpdate.json()).toMatchObject({ title: "reference_not_found", code: "ER:REF" });

    // ADR-0035: a verdict-critical clause cannot be satisfied without a claim
    // that establishes it, so the unbound CL:UNV is refused…
    const unbacked = await post("/clause-status-updates", {
      clauseId: clause.json().id,
      status: "CS:SAT",
      evidence: "E:PRF",
      at: "2026-01-01T00:00:00.000Z",
    });
    expect(unbacked.statusCode, unbacked.body).toBe(422);
    expect(unbacked.json().violations[0].rule).toBe("clause-satisfaction-unbacked");

    // …while a non-critical precondition still moves through the audit row.
    const precondition = await post("/clauses", {
      problemId: problem.id,
      type: "CL:PRE",
      statement: "The input is well-formed.",
    });
    expect(precondition.json()).toMatchObject({ status: "CS:UCK", verdictCritical: false });
    const update = await post("/clause-status-updates", {
      clauseId: precondition.json().id,
      status: "CS:SAT",
      evidence: "E:PRF",
      at: "2026-01-01T00:00:00.000Z",
    });
    expect(update.statusCode, update.body).toBe(201);
    expect(update.json().previousStatus).toBe("CS:UCK");
    expect((await get(`/clauses/${precondition.json().id}`)).json()).toMatchObject({ status: "CS:SAT", evidence: "E:PRF" });
  });

  it("remembers idempotent updates and deletes", async () => {
    const { app, jwt, post, del, problem } = await ctx("crud-idempotent-update-delete");
    const claim = (
      await post("/claims", {
        problemId: problem.id,
        agentId: "agent-1",
        statement: "Mutable statement.",
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();

    const updateHeaders = { ...auth(jwt), "idempotency-key": "crud-update" };
    const firstUpdate = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: updateHeaders,
      payload: { statement: "Changed statement." },
    });
    expect(firstUpdate.statusCode, firstUpdate.body).toBe(200);
    const replayUpdate = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: updateHeaders,
      payload: { statement: "Changed statement." },
    });
    expect(replayUpdate.json().id).toBe(firstUpdate.json().id);

    const deleteHeaders = { ...updateHeaders, "idempotency-key": "crud-delete" };
    const firstDelete = await app.inject({
      method: "DELETE",
      url: `/claims/${claim.id}`,
      headers: deleteHeaders,
    });
    expect(firstDelete.statusCode, firstDelete.body).toBe(204);
    const replayDelete = await app.inject({
      method: "DELETE",
      url: `/claims/${claim.id}`,
      headers: deleteHeaders,
    });
    expect(replayDelete.statusCode, replayDelete.body).toBe(204);

    const missingDelete = await del("/claims/not-there");
    expect(missingDelete.statusCode, missingDelete.body).toBe(404);
  });
});
