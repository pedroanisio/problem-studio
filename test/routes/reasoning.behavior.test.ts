// Behavioral coverage for the FRAME Phase 2 reasoning routes — exercised through
// the real app + persistence (pg-mem). Kept separate from reasoning.routes.test.ts
// ON PURPOSE: importing the route module statically loads auth.ts and snapshots
// JWKS_URI before the harness can set it (auth would fall back to the local HMAC
// path and 500). This file imports ONLY the harness, which sets the auth env
// before it dynamically loads buildApp.
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });
  const newProblem = async () => (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
  const claim = async (problemId: string) =>
    (await post("/claims", { problemId, agentId: "agent-1", statement: "Mercury is a planet.", domainContext: "astronomy", kind: "empirical", confidenceLevel: "high" })).json();
  return { post, get, newProblem, claim };
}

describe("Phase 2 reasoning — extract + resolve candidate", () => {
  it("extract creates pending candidates via the deterministic extractor", async () => {
    const { post, newProblem } = await ctx();
    const p = await newProblem();
    const res = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Mercury is a planet." });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().count).toBeGreaterThanOrEqual(1);
    const c = res.json().items[0];
    expect(c.status).toBe("pending");
    expect(c.subject).toBe("Mercury");
    expect(c.predicate).toBe("is_a");
  });

  it("accepting a claim-scoped candidate materializes the triple onto the claim", async () => {
    const { post, get, newProblem, claim } = await ctx();
    const p = await newProblem();
    const c = await claim(p.id);
    const ext = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Mercury is a planet.", sourceTable: "claims", sourceId: c.id });
    const candidateId = ext.json().items[0].id;

    const resolved = await post(`/canonical-triple-candidates/${candidateId}/resolve`, { outcome: "accepted", reviewedByAgentId: "agent-1", note: "looks right" });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect(resolved.json().status).toBe("accepted");
    expect(resolved.json().appliedAt).toBeTruthy();

    const updated = await get(`/claims/${c.id}`);
    expect(updated.json().subject).toBe("Mercury");
    expect(updated.json().predicate).toBe("is_a");
  });

  it("rejecting a candidate leaves the source untouched; re-resolving is 409", async () => {
    const { post, get, newProblem, claim } = await ctx();
    const p = await newProblem();
    const c = await claim(p.id);
    const ext = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Mercury is a planet.", sourceTable: "claims", sourceId: c.id });
    const candidateId = ext.json().items[0].id;

    const rej = await post(`/canonical-triple-candidates/${candidateId}/resolve`, { outcome: "rejected", reviewedByAgentId: "agent-1" });
    expect(rej.statusCode, rej.body).toBe(200);
    expect(rej.json().status).toBe("rejected");
    expect((await get(`/claims/${c.id}`)).json().subject).toBeNull(); // untouched

    const again = await post(`/canonical-triple-candidates/${candidateId}/resolve`, { outcome: "accepted", reviewedByAgentId: "agent-1" });
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().title).toBe("invalid_state_transition");
  });

  it("candidate resolve validates the body (422) and unknown id (404)", async () => {
    const { post } = await ctx();
    expect((await post("/canonical-triple-candidates/none/resolve", { outcome: "accepted" })).statusCode).toBe(422); // no actor
    expect((await post("/canonical-triple-candidates/none/resolve", { outcome: "accepted", reviewedByAgentId: "a1" })).statusCode).toBe(404);
  });
});

describe("Phase 2 reasoning — infer + resolve inference", () => {
  const axiom = (post: any, problemId: string, subject: string, object: string) =>
    post("/ontology-axioms", { problemId, axiomType: "entity_subsumption", subject, predicate: "subclass_of", object, confidence: 0.9, assertedByAgentId: "agent-1" });

  it("infer derives transitive subsumption and stores pending inferences", async () => {
    const { post, newProblem } = await ctx();
    const p = await newProblem();
    expect((await axiom(post, p.id, "Mercury", "Planet")).statusCode).toBe(201);
    expect((await axiom(post, p.id, "Planet", "Body")).statusCode).toBe(201);

    const inf = await post(`/problems/${p.id}/reasoning/infer`);
    expect(inf.statusCode, inf.body).toBe(201);
    const derived = inf.json().items.find((i: { subject: string; object: string }) => i.subject === "Mercury" && i.object === "Body");
    expect(derived, "expected transitive Mercury⊑Body").toBeTruthy();
    expect(derived.inferenceType).toBe("entity_subsumption");
    expect(derived.status).toBe("pending");
  });

  it("accepting an inference materializes it into ontology_axioms; 409 on re-resolve", async () => {
    const { post, get, newProblem } = await ctx();
    const p = await newProblem();
    await axiom(post, p.id, "Mercury", "Planet");
    await axiom(post, p.id, "Planet", "Body");
    const before = (await get("/ontology-axioms?limit=200")).json().items.length;

    const inf = await post(`/problems/${p.id}/reasoning/infer`);
    const derived = inf.json().items.find((i: { subject: string; object: string }) => i.subject === "Mercury" && i.object === "Body");

    const accepted = await post(`/reasoning-inferences/${derived.id}/resolve`, { outcome: "accepted", reviewedByAgentId: "agent-1" });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().status).toBe("accepted");
    expect(accepted.json().propagatedToTable).toBe("ontology_axioms");
    expect((await get("/ontology-axioms?limit=200")).json().items.length).toBe(before + 1);

    const again = await post(`/reasoning-inferences/${derived.id}/resolve`, { outcome: "rejected", reviewedByAgentId: "agent-1" });
    expect(again.statusCode, again.body).toBe(409);
  });

  it("rejecting an inference does not propagate", async () => {
    const { post, get, newProblem } = await ctx();
    const p = await newProblem();
    await axiom(post, p.id, "Mercury", "Planet");
    await axiom(post, p.id, "Planet", "Body");
    const before = (await get("/ontology-axioms?limit=200")).json().items.length;
    const inf = await post(`/problems/${p.id}/reasoning/infer`);
    const derived = inf.json().items.find((i: { subject: string; object: string }) => i.subject === "Mercury" && i.object === "Body");

    const rej = await post(`/reasoning-inferences/${derived.id}/resolve`, { outcome: "rejected", reviewedByAgentId: "agent-1" });
    expect(rej.statusCode, rej.body).toBe(200);
    expect(rej.json().status).toBe("rejected");
    expect(rej.json().propagatedToTable).toBeNull();
    expect((await get("/ontology-axioms?limit=200")).json().items.length).toBe(before); // unchanged
  });

  it("inference resolve handles unknown id (404)", async () => {
    const { post } = await ctx();
    expect((await post("/reasoning-inferences/none/resolve", { outcome: "rejected", reviewedByAgentId: "a1" })).statusCode).toBe(404);
  });
});
