// Integration tests for the FRAME Phase 1a review/resolve surface.
// PALS's LAW — resolution outcomes are read back (claim state, audit log, the
// resolved verdict) rather than trusted from the resolve response.
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });
  const newProblem = async () => (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
  return { app, jwt, post, get, newProblem };
}

const claim = (problemId: string, statement: string, subject: string, predicate: string) => ({
  problemId, agentId: "agent-1", statement, domainContext: "physics", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "high", subject, predicate,
});

/** Set up a problem with a flagged claim-vs-claim semantic duplicate; return ids. */
async function flaggedPair(post: any, newProblem: any) {
  const p = await newProblem();
  await post("/entity-equivalences", { problemId: p.id, entityA: "light", entityB: "speedOfLight", confidence: 0.94, assertedByAgentId: "agent-1" });
  await post("/property-equivalences", { problemId: p.id, propertyA: "velocity", propertyB: "constancy", confidence: 0.9, assertedByAgentId: "agent-1" });
  const a = (await post("/claims", claim(p.id, "Light travels at constant velocity c.", "light", "velocity"))).json();
  const b = (await post("/claims", claim(p.id, "The speed of light is invariant.", "speedOfLight", "constancy"))).json();
  return { problem: p, aId: a.id, bId: b.id };
}

const reviewIdFor = async (get: any, sourceId: string): Promise<string | undefined> => {
  const res = await get("/dedup-reviews?limit=200");
  expect(res.statusCode, res.body).toBe(200);
  return res.json().items.find((r: { sourceId: string }) => r.sourceId === sourceId)?.id;
};

describe("FRAME Phase 1a — dedup review/resolve", () => {
  it("lists a flagged verdict in the pending queue", async () => {
    const { post, get, newProblem } = await ctx();
    const { bId, aId } = await flaggedPair(post, newProblem);
    const res = await get("/dedup-reviews?limit=200");
    expect(res.statusCode, res.body).toBe(200);
    const item = res.json().items.find((r: { sourceId: string }) => r.sourceId === bId);
    expect(item).toBeTruthy();
    expect(item.matchType).toBe("entity_equivalence");
    expect(item.targetId).toBe(aId);
    expect(item.humanReviewRequired).toBe(true);
    expect(item.reviewOutcome).toBeNull();
  });

  it("merge supersedes the source claim (audited) and resolves + dequeues the verdict", async () => {
    const { post, get, newProblem } = await ctx();
    const { aId, bId } = await flaggedPair(post, newProblem);
    const reviewId = await reviewIdFor(get, bId);
    expect(reviewId).toBeTruthy();

    const resolved = await post(`/dedup-reviews/${reviewId}/resolve`, { outcome: "merged", reviewedByAgentId: "agent-1", note: "same postulate" });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect(resolved.json().reviewOutcome).toBe("merged");
    expect(resolved.json().humanReviewRequired).toBe(false);

    // source claim B is now superseded by A …
    const b = await get(`/claims/${bId}`);
    expect(b.json().lifecycleStatus).toBe("superseded");
    expect(b.json().supersededBy).toBe(aId);

    // … the transition is audited (§6.2 reused) …
    const audit = await get("/claim-audit-log?limit=200");
    const rows = audit.json().items.filter((r: { claimId: string }) => r.claimId === bId);
    expect(rows).toHaveLength(1);
    expect(rows[0].previousState).toBe("asserted");
    expect(rows[0].newState).toBe("superseded");
    expect(rows[0].changedByAgentId).toBe("agent-1");

    // … and the verdict is no longer pending.
    expect(await reviewIdFor(get, bId)).toBeUndefined();
  });

  it("kept_distinct resolves the verdict without changing the source claim", async () => {
    const { post, get, newProblem } = await ctx();
    const { bId } = await flaggedPair(post, newProblem);
    const reviewId = await reviewIdFor(get, bId);
    const resolved = await post(`/dedup-reviews/${reviewId}/resolve`, { outcome: "kept_distinct", reviewedByAgentId: "agent-1" });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect(resolved.json().reviewOutcome).toBe("kept_distinct");

    const b = await get(`/claims/${bId}`);
    expect(b.json().lifecycleStatus).toBe("asserted"); // unchanged
    expect(await reviewIdFor(get, bId)).toBeUndefined(); // dequeued
  });

  it("resolving an already-resolved verdict is 409 invalid_state_transition", async () => {
    const { post, get, newProblem } = await ctx();
    const { bId } = await flaggedPair(post, newProblem);
    const reviewId = await reviewIdFor(get, bId);
    expect((await post(`/dedup-reviews/${reviewId}/resolve`, { outcome: "kept_distinct", reviewedByAgentId: "agent-1" })).statusCode).toBe(200);
    const again = await post(`/dedup-reviews/${reviewId}/resolve`, { outcome: "merged", reviewedByAgentId: "agent-1" });
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().title).toBe("invalid_state_transition");
  });

  it("resolving an unknown verdict id is 404", async () => {
    const { post } = await ctx();
    const res = await post("/dedup-reviews/does-not-exist/resolve", { outcome: "kept_distinct", reviewedByAgentId: "agent-1" });
    expect(res.statusCode, res.body).toBe(404);
  });

  it("a missing outcome / actor is rejected 422 before any write", async () => {
    const { post, get, newProblem } = await ctx();
    const { bId } = await flaggedPair(post, newProblem);
    const reviewId = await reviewIdFor(get, bId);
    expect((await post(`/dedup-reviews/${reviewId}/resolve`, { outcome: "merged" })).statusCode).toBe(422); // no actor
    expect((await post(`/dedup-reviews/${reviewId}/resolve`, { reviewedByAgentId: "agent-1" })).statusCode).toBe(422); // no outcome
    expect(await reviewIdFor(get, bId)).toBe(reviewId); // still pending — nothing written
  });

  it("merge is rejected 422 for fact verdicts (facts have no supersession)", async () => {
    const { post, get, newProblem } = await ctx();
    const p = await newProblem();
    await post("/entity-equivalences", { problemId: p.id, entityA: "h2o", entityB: "water", confidence: 0.99, assertedByAgentId: "agent-1" });
    await post("/property-equivalences", { problemId: p.id, propertyA: "boilingPoint", propertyB: "vaporizationTemp", confidence: 0.95, assertedByAgentId: "agent-1" });
    const fa = (await post("/facts", { problemId: p.id, statement: "Water boils at 100C.", domainContext: "chem", kind: "given", epistemicCategory: "empirical", subject: "water", predicate: "boilingPoint" })).json();
    const fb = await post("/facts", { problemId: p.id, statement: "H2O vaporizes at 100 degrees Celsius.", domainContext: "chem", kind: "given", epistemicCategory: "empirical", subject: "h2o", predicate: "vaporizationTemp" });
    expect(fb.statusCode, fb.body).toBe(201);
    const reviewId = await reviewIdFor(get, fb.json().id);
    expect(reviewId).toBeTruthy();
    const res = await post(`/dedup-reviews/${reviewId}/resolve`, { outcome: "merged", reviewedByAgentId: "agent-1" });
    expect(res.statusCode, res.body).toBe(422);
    // the verdict stays pending and unresolved
    expect(await reviewIdFor(get, fb.json().id)).toBe(reviewId);
    expect(fa.id).toBeTruthy();
  });
});
