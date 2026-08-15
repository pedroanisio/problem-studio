// Full CRUD-verb roundtrip over the uniform frame_core surface. Exercises the
// factory's list / get / update / remove handlers and their not_found branches
// (the create path is covered by dedup.roundtrip + persistence.roundtrip), plus
// the dedup re-canonicalization branch on PATCH. PALS's LAW: each mutation is
// read back through a subsequent request rather than trusted from its own reply.
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

// Each test shares one process-wide token bucket (test JWTs carry no `sub`, so
// the limiter falls back to a single ip: key). Reset between tests so request
// counts don't entangle — same hook test/unit/rateLimit.test.ts uses.
beforeEach(() => __resetRateLimit());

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

  // Pagination used to CLAMP out-of-range values in silence (offset=-5 → 0,
  // limit=999 → 200). That is the same silent-drop defect as the ignored
  // problem_id filter, so the contract now rejects instead — see
  // test/routes/crud-list-query-contract.test.ts. The nextCursor behaviour
  // this test was really guarding is unchanged.
  it("list pagination exposes nextCursor and refuses out-of-range values", async () => {
    const { app, jwt } = await ctx();
    for (const name of ["A", "B"]) {
      const created = await app.inject({
        method: "POST",
        url: "/agents",
        headers: auth(jwt),
        payload: { type: "human", name, firstSeen: iso, lastSeen: iso },
      });
      expect(created.statusCode, created.body).toBe(201);
    }

    const firstPage = await app.inject({ method: "GET", url: "/agents?limit=1&offset=0", headers: auth(jwt) });
    expect(firstPage.statusCode, firstPage.body).toBe(200);
    expect(firstPage.json().items).toHaveLength(1);
    expect(firstPage.json().nextCursor).toBe("1");

    const defaultPage = await app.inject({ method: "GET", url: "/agents", headers: auth(jwt) });
    expect(defaultPage.statusCode, defaultPage.body).toBe(200);
    expect(defaultPage.json().nextCursor).toBeNull();

    const negativeOffset = await app.inject({ method: "GET", url: "/agents?limit=1&offset=-5", headers: auth(jwt) });
    expect(negativeOffset.statusCode, negativeOffset.body).toBe(422);
  });

  it("PATCH and DELETE support idempotent replay", async () => {
    const { app, jwt } = await ctx();
    const created = (
      await app.inject({
        method: "POST",
        url: "/agents",
        headers: auth(jwt),
        payload: { type: "human", name: "Idem", firstSeen: iso, lastSeen: iso },
      })
    ).json();

    const patchHeaders = { ...auth(jwt), "idempotency-key": "patch-agent" };
    const patchPayload = { status: "retired" };
    const firstPatch = await app.inject({ method: "PATCH", url: `/agents/${created.id}`, headers: patchHeaders, payload: patchPayload });
    expect(firstPatch.statusCode, firstPatch.body).toBe(200);
    const replayPatch = await app.inject({ method: "PATCH", url: `/agents/${created.id}`, headers: patchHeaders, payload: patchPayload });
    expect(replayPatch.statusCode, replayPatch.body).toBe(200);
    expect(replayPatch.json().id).toBe(created.id);
    const patchConflict = await app.inject({
      method: "PATCH",
      url: `/agents/${created.id}`,
      headers: patchHeaders,
      payload: { status: "active" },
    });
    expect(patchConflict.statusCode, patchConflict.body).toBe(409);

    const deleteHeaders = { ...auth(jwt), "idempotency-key": "delete-agent" };
    const firstDelete = await app.inject({ method: "DELETE", url: `/agents/${created.id}`, headers: deleteHeaders });
    expect(firstDelete.statusCode, firstDelete.body).toBe(204);
    const replayDelete = await app.inject({ method: "DELETE", url: `/agents/${created.id}`, headers: deleteHeaders });
    expect(replayDelete.statusCode, replayDelete.body).toBe(204);
  });

  it("PATCH validates update payloads before writing", async () => {
    const { app, jwt } = await ctx();
    const created = (
      await app.inject({
        method: "POST",
        url: "/agents",
        headers: auth(jwt),
        payload: { type: "human", name: "Validated", firstSeen: iso, lastSeen: iso },
      })
    ).json();

    const patched = await app.inject({
      method: "PATCH",
      url: `/agents/${created.id}`,
      headers: auth(jwt),
      payload: { status: "not-a-status" },
    });
    expect(patched.statusCode, patched.body).toBe(422);
  });
});

describe("CRUD PATCH audits a claim lifecycle transition (§6.2)", () => {
  async function newClaim(app: any, jwt: string) {
    const problem = (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })).json();
    return (await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: { problemId: problem.id, agentId: "agent-1", statement: "Audit me.", domainContext: "dc", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "low" },
    })).json();
  }

  const auditRowsFor = async (app: any, jwt: string, claimId: string) => {
    const res = await app.inject({ method: "GET", url: "/claim-audit-log?limit=200", headers: auth(jwt) });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().items.filter((r: { claimId: string }) => r.claimId === claimId);
  };

  it("transition with changedByAgentId appends an append-only audit row", async () => {
    const { app, jwt } = await ctx();
    const claim = await newClaim(app, jwt);
    expect(claim.lifecycleStatus).toBe("asserted");

    const patched = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: auth(jwt),
      payload: { lifecycleStatus: "assumed", changedByAgentId: "agent-1", changeReason: "used as a premise" },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json().lifecycleStatus).toBe("assumed");
    expect(patched.json().qualityStatus).toBe("CNJ");
    expect(patched.json().confidenceLevel).toBe("low");

    const rows = await auditRowsFor(app, jwt, claim.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].previousState).toBe("asserted");
    expect(rows[0].newState).toBe("assumed");
    expect(rows[0].changedByAgentId).toBe("agent-1");
    expect(rows[0].reason).toBe("used as a premise");
  });

  it("cannot mark a claim proven without verification-grade evidence", async () => {
    const { app, jwt } = await ctx();
    const claim = await newClaim(app, jwt);

    const patched = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: auth(jwt),
      payload: { lifecycleStatus: "proven", changedByAgentId: "agent-1", changeReason: "unsupported proof claim" },
    });
    expect(patched.statusCode, patched.body).toBe(422);
    expect(patched.json().detail).toContain("VRF requires evidence");
    expect(await auditRowsFor(app, jwt, claim.id)).toHaveLength(0);
  });

  it("transition WITHOUT changedByAgentId is rejected 422 and nothing is written (atomic)", async () => {
    const { app, jwt } = await ctx();
    const claim = await newClaim(app, jwt);

    const patched = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: auth(jwt),
      payload: { lifecycleStatus: "proven" },
    });
    expect(patched.statusCode, patched.body).toBe(422);

    // State unchanged …
    const got = await app.inject({ method: "GET", url: `/claims/${claim.id}`, headers: auth(jwt) });
    expect(got.json().lifecycleStatus).toBe("asserted");
    // … and no audit row written.
    expect(await auditRowsFor(app, jwt, claim.id)).toHaveLength(0);
  });

  it("a non-transition PATCH (statement only) writes no audit row", async () => {
    const { app, jwt } = await ctx();
    const claim = await newClaim(app, jwt);

    const patched = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: auth(jwt),
      payload: { statement: "Edited but same lifecycle." },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(await auditRowsFor(app, jwt, claim.id)).toHaveLength(0);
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
      payload: { problemId: problem.id, agentId: "agent-1", statement: "Original statement.", domainContext: "dc", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "low" },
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

describe("FRAME invariant branches in the CRUD factory", () => {
  async function problemAndClaims(app: any, jwt: string) {
    const problem = (
      await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
    ).json();
    const makeClaim = async (statement: string) =>
      (
        await app.inject({
          method: "POST",
          url: "/claims",
          headers: auth(jwt),
          payload: { problemId: problem.id, agentId: "agent-1", statement, domainContext: "dc", kind: "empirical", falsifier: "a concrete counterexample would refute this" },
        })
      ).json();
    return { problem, claimA: await makeClaim("A implies B."), claimB: await makeClaim("B depends on A.") };
  }

  it("rejects authoritative claim creation without matching evidence", async () => {
    const { app, jwt } = await ctx();
    const problem = (
      await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
    ).json();

    const res = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        agentId: "agent-1",
        statement: "This is verified without evidence.",
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
        qualityStatus: "VRF",
        lifecyclePhase: "ACT",
      },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().detail).toContain("VRF requires evidence");
  });

  it("rejects inconsistent claim state views", async () => {
    const { app, jwt } = await ctx();
    const problem = (
      await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
    ).json();
    const claim = (
      await app.inject({
        method: "POST",
        url: "/claims",
        headers: auth(jwt),
        payload: { problemId: problem.id, agentId: "agent-1", statement: "State mismatch.", domainContext: "dc", kind: "empirical", falsifier: "a concrete counterexample would refute this" },
      })
    ).json();

    const lifecycleMismatch = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: auth(jwt),
      payload: { lifecycleStatus: "proven", qualityStatus: "ASR", lifecyclePhase: "ACT", changedByAgentId: "agent-1" },
    });
    expect(lifecycleMismatch.statusCode, lifecycleMismatch.body).toBe(422);
    expect(lifecycleMismatch.json().detail).toContain("inconsistent");

    const confidenceMismatch = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers: auth(jwt),
      payload: { qualityStatus: "CNJ", confidenceLevel: "high", changedByAgentId: "agent-1" },
    });
    expect(confidenceMismatch.statusCode, confidenceMismatch.body).toBe(422);
    expect(confidenceMismatch.json().detail).toContain("confidenceLevel");
  });

  it("enforces the claim relationship DAG on create and update", async () => {
    const { app, jwt } = await ctx();
    const { problem, claimA, claimB } = await problemAndClaims(app, jwt);

    // ADR-0021: depends_on is premise-bearing. The subject here is the DAG law.
    const post = (url: string, payload?: unknown) =>
      app.inject({ method: "POST", url, headers: auth(jwt), payload });
    const frameSessionId = await premiseSession(post as never, problem.id, "agent-1").accept(claimA.id, claimB.id);

    const aToB = await app.inject({
      method: "POST",
      url: "/claim-relationships",
      headers: auth(jwt),
      payload: { problemId: problem.id, fromClaimId: claimA.id, toClaimId: claimB.id, type: "depends_on", frameSessionId },
    });
    expect(aToB.statusCode, aToB.body).toBe(201);

    const cycle = await app.inject({
      method: "POST",
      url: "/claim-relationships",
      headers: auth(jwt),
      payload: { problemId: problem.id, fromClaimId: claimB.id, toClaimId: claimA.id, type: "depends_on", frameSessionId },
    });
    expect(cycle.statusCode, cycle.body).toBe(422);
    expect(cycle.json().detail).toContain("cycle");

    const supports = (
      await app.inject({
        method: "POST",
        url: "/claim-relationships",
        headers: auth(jwt),
        payload: { problemId: problem.id, fromClaimId: claimB.id, toClaimId: claimA.id, type: "supports" },
      })
    ).json();

    const updateCycle = await app.inject({
      method: "PATCH",
      url: `/claim-relationships/${supports.id}`,
      headers: auth(jwt),
      payload: { type: "depends_on", frameSessionId },
    });
    expect(updateCycle.statusCode, updateCycle.body).toBe(422);
    expect(updateCycle.json().detail).toContain("cycle");
  });

  it("validates problem verdicts on create and patch", async () => {
    const { app, jwt } = await ctx();
    const createSolved = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Solved?", domain: "d", target: "t", problemVerdict: "V:SOL" },
    });
    expect(createSolved.statusCode, createSolved.body).toBe(422);

    const problem = (
      await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
    ).json();
    const patchSolved = await app.inject({
      method: "PATCH",
      url: `/problems/${problem.id}`,
      headers: auth(jwt),
      payload: { problemVerdict: "V:SOL" },
    });
    expect(patchSolved.statusCode, patchSolved.body).toBe(422);
  });

  it("rejects a clause status update for an unknown clause", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "POST",
      url: "/clause-status-updates",
      headers: auth(jwt),
      payload: { clauseId: "clause:nope", status: "CS:SAT", at: iso },
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({ title: "reference_not_found", code: "ER:REF" });
  });
});
