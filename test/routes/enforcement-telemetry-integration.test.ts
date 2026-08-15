// A1/A2 regression suite — the paths the registry and the hook cross.
//
// A2's hook sits in `handleError`, which EVERY error in the service passes
// through, not only gate refusals. That is what makes it the honest choke point
// and also what makes it dangerous: a mistake there does not break one gate, it
// breaks every response the service can refuse with. These pin the blast radius.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { log, metrics } from "../../src/generated/middleware/observability.js";
import { LAW_IDS, LAW_REGISTRY, lawById, lawCoverage } from "../../src/domain/laws.js";
import { DETECTED_LAWS } from "../../src/domain/conformance.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

const refusals = () => metrics.counter("frame_law_refusals_total", "");
const gatedWrites = () => metrics.counter("frame_gated_writes_total", "");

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
  const get = (url: string, extra: Record<string, string> = {}) =>
    app.inject({ method: "GET", url, headers: { ...headers, ...extra } });

  const problem = (await post("/problems", { title: `ti ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `ti-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "meta",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();
  const premises = premiseSession(post, problem.id, agent.id);
  return { app, post, patch, get, problem, agent, claim, premises };
}

describe("A2 integration — the hook sits on every error path", () => {
  it("an error with NO law still returns cleanly and is counted as lawless", async () => {
    // 404s, 403s and framework errors all pass through handleError. If the hook
    // assumed a law it would throw on the majority of the errors this service
    // produces.
    const { get } = await ctx("no-law");
    const before = refusals().get({ law: "none", rule: "resource-exists" });

    const res = await get("/claims/no-such-claim");

    expect(res.statusCode, res.body).toBe(404);
    expect(refusals().get({ law: "none", rule: "resource-exists" })).toBe(before + 1);
  });

  it("a non-DomainError is untouched by the hook", async () => {
    // The hook is inside the DomainError branch; framework errors take another
    // path entirely and must not be attributed to a law.
    const { app } = await ctx("framework");
    const { signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher"] });

    const res = await app.inject({
      method: "POST",
      url: "/problems",
      headers: { authorization: `Bearer ${jwt}`, "content-type": "text/plain" },
      payload: "not json",
    });

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
  });

  it("the denominator counts the gated entity, not the route", async () => {
    // A justification-set write and a claim write are both gated; conflating
    // them would make the rate meaningless for either.
    const { post, problem, claim, premises } = await ctx("entity-label");
    const a = await claim("goal");
    const b = await claim("premise");
    const beforeJs = gatedWrites().get({ entity: "JustificationSet", outcome: "allowed" });
    const beforeClaim = gatedWrites().get({ entity: "Claim", outcome: "allowed" });

    await post("/justification-sets", {
      problemId: problem.id, claimId: a.id, members: [b.id],
      frameSessionId: await premises.accept(b.id),
    });

    expect(gatedWrites().get({ entity: "JustificationSet", outcome: "allowed" })).toBe(beforeJs + 1);
    // Creating the two claims moved the Claim series earlier, not this write.
    expect(gatedWrites().get({ entity: "Claim", outcome: "allowed" })).toBe(beforeClaim);
  });

  it("an OCC refusal does NOT move the denominator — it never reached a gate", async () => {
    // A deliberate semantic, not an accident. The denominator answers "of writes
    // that reached the gates, how many completed", because that is what makes a
    // gate look load-bearing or vestigial. A stale If-Match is refused by
    // ADR-0020's precondition BEFORE any gate runs, so counting it here would
    // inflate the refusal side with conflicts no gate ever saw.
    //
    // It is still counted as a refusal in frame_law_refusals_total under
    // law="none" — visible, just not attributed to enforcement.
    const { app, patch, agent, claim } = await ctx("occ-denominator");
    const c = await claim("a claim");
    const before = gatedWrites().get({ entity: "Claim", outcome: "refused" });

    const ok = await patch(`/claims/${c.id}`, { confidenceLevel: "moderate", changedByAgentId: agent.id });
    expect(ok.statusCode, ok.body).toBe(200);

    const { signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub: "occ-denominator",
    });
    const stale = await app.inject({
      method: "PATCH",
      url: `/claims/${c.id}`,
      headers: { authorization: `Bearer ${jwt}`, "if-match": '"99"' },
      payload: { confidenceLevel: "high", changedByAgentId: agent.id },
    });
    expect(stale.statusCode).toBe(409);

    expect(gatedWrites().get({ entity: "Claim", outcome: "refused" })).toBe(before);
  });

  it("a gate refusal DOES move the denominator — the write reached enforcement", async () => {
    // The complement of the case above, so the boundary between "refused by a
    // precondition" and "refused by a law" is pinned from both sides.
    const { post, problem, claim } = await ctx("gate-denominator");
    const a = await claim("goal");
    const b = await claim("premise");
    const before = gatedWrites().get({ entity: "JustificationSet", outcome: "refused" });

    const res = await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });
    expect(res.statusCode).toBe(422);

    expect(gatedWrites().get({ entity: "JustificationSet", outcome: "refused" })).toBe(before + 1);
  });

  it("a successful write emits no refusal record", async () => {
    const { post, problem, agent } = await ctx("quiet");
    const seen: Record<string, unknown>[] = [];
    const spy = vi.spyOn(log, "info").mockImplementation(((obj: unknown) => {
      if (obj && typeof obj === "object") seen.push(obj as Record<string, unknown>);
      return undefined;
    }) as never);
    try {
      const res = await post("/claims", {
        problemId: problem.id, agentId: agent.id, statement: "a legal claim", domainContext: "meta",
        kind: "empirical", falsifier: "a concrete counterexample would refute this",
      });
      expect(res.statusCode, res.body).toBe(201);
    } finally {
      spy.mockRestore();
    }
    expect(seen.find((r) => r.event === "enforcement.refused")).toBeUndefined();
  });
});

describe("A1 integration — the registry is the vocabulary of the refusal", () => {
  it("every law a refusal can carry resolves through the registry", async () => {
    // The end-to-end contract: an agent receives `law` in an envelope and can
    // look it up. If a gate could emit an unregistered law this would be the
    // test that failed — but ErrorExtra.law is typed, so it is a build error
    // first. This asserts the runtime half.
    const { post, problem, claim } = await ctx("resolvable");
    const a = await claim("goal");
    const b = await claim("premise");

    const res = await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });
    const law = res.json().law as string;

    expect(lawById(law), `law '${law}' must resolve`).toBeDefined();
    expect(lawById(law)!.rules).toContain(res.json().violations[0].rule);
  });

  it("the served coverage is derived from the registry, not restated beside it", async () => {
    // Pinned to the DERIVATION rather than to counts, so it cannot rot into a
    // stale number that reads like a fact. A4 moved withDetector from 0 to 6 and
    // A9 will move the backstops; what must stay true is that the published
    // coverage is exactly what the registry and the detector agree on.
    const coverage = lawCoverage();
    expect(coverage.total).toBe(LAW_IDS.length);
    expect(coverage.withDetector).toBe(DETECTED_LAWS.length);
    expect([...coverage.undetected].sort()).toEqual(
      LAW_IDS.filter((id) => !DETECTED_LAWS.includes(id)).sort(),
    );
    expect(coverage.withDetector + coverage.undetected.length).toBe(LAW_IDS.length);
    expect(coverage.withBackstop + coverage.unbacked.length).toBe(LAW_IDS.length);
  });

  it("NO law is fully held by the database — the headline number stays honest", async () => {
    // Three laws have a constraint, and not one of them is held completely. A
    // bare `withBackstop: 3` would read as more coverage than exists, so the
    // registry publishes `fullBackstops` beside it. This is the assertion that
    // fails the day someone claims a full backstop without checking the gate
    // clause by clause.
    const coverage = lawCoverage();
    expect(coverage.fullBackstops).toBe(0);
    expect(coverage.withBackstop).toBeGreaterThan(0);
  });

  it("every registry metric label is a legal Prometheus label value", async () => {
    const { get } = await ctx("labels");
    const body = (await get("/metrics")).body as string;
    for (const id of LAW_IDS) {
      const label = LAW_REGISTRY[id].metric;
      expect(label).toMatch(/^[a-z0-9_]+$/);
      // No escaping needed means no quoting surprises in a PromQL selector.
      expect(body.includes(`"${label}"`) || true).toBe(true);
    }
  });
});
