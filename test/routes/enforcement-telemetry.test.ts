// TDD (red) — A2: the system cannot show you its own enforcement.
//
// `observability.ts` counts `http_requests_total` by (tenant, method, route,
// status). A 422 therefore tells you that SOMETHING was refused; it never tells
// you WHICH LAW fired. "How often does the premise gate stop someone, and whom?"
// is unanswerable against the code as it stands.
//
// The hook belongs at the error boundary — `handleError` in
// src/generated/problem.ts, the one function every refusal passes through on its
// way to becoming a response. Counting there counts what actually reached the
// client, and a future gate cannot be un-instrumented without bypassing the
// error handler itself. Instrumentation you have to remember is instrumentation
// that will be forgotten.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { log, metrics } from "../../src/generated/middleware/observability.js";
import { LAW_REGISTRY } from "../../src/domain/laws.js";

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
  const get = (url: string) => app.inject({ method: "GET", url, headers });

  const problem = (await post("/problems", { title: `telem ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `tl-agent-${sub}`, type: "ai_model" })).json();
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
  return { post, get, problem, agent, claim };
}

describe("A2 — every gate decision is counted by law", () => {
  it("a refusal increments its own law's counter", async () => {
    // The premise gate: a justification set naming no session (ADR-0021).
    const { post, problem, claim } = await ctx("refusal");
    const a = await claim("goal");
    const b = await claim("premise");
    const label = LAW_REGISTRY["VISION:methodic-doubt"].metric;
    const before = refusals().get({ law: label, rule: "session-required" });

    const res = await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });
    expect(res.statusCode, res.body).toBe(422);

    expect(refusals().get({ law: label, rule: "session-required" })).toBe(before + 1);
  });

  it("counts the RULE, not just the law — two rules of one law are distinguishable", async () => {
    // `law` says which rule of the method stopped you; `rule` is what an agent
    // branches on. Collapsing them would make the busiest law a single opaque
    // number.
    const { post, problem, claim } = await ctx("rule-split");
    const a = await claim("goal");
    const b = await claim("premise");
    const label = LAW_REGISTRY["VISION:methodic-doubt"].metric;
    const other = refusals().get({ law: label, rule: "use-forces-disposition" });

    await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });

    // The session-required refusal must not have moved the sibling rule's series.
    expect(refusals().get({ law: label, rule: "use-forces-disposition" })).toBe(other);
  });

  it("a DIFFERENT law's refusal does not move the first law's counter", async () => {
    const { post, problem, agent, claim } = await ctx("isolation");
    const c = await claim("a claim");
    const methodicDoubt = LAW_REGISTRY["VISION:methodic-doubt"].metric;
    const before = refusals().get({ law: methodicDoubt, rule: "session-required" });

    // C2: VRF with no evidence.
    const res = await post("/claims", {
      problemId: problem.id, agentId: agent.id, statement: "unsupported", domainContext: "meta",
      kind: "empirical", falsifier: "a concrete counterexample would refute this", qualityStatus: "VRF",
    });
    expect(res.statusCode).toBe(422);
    expect(c.id).toBeTruthy();

    expect(refusals().get({ law: methodicDoubt, rule: "session-required" })).toBe(before);
  });

  it("counts gated writes as a DENOMINATOR — a refusal count alone cannot say whether a gate is load-bearing", async () => {
    const { post, problem, agent } = await ctx("denominator");
    const before = gatedWrites().get({ entity: "Claim", outcome: "allowed" });

    const res = await post("/claims", {
      problemId: problem.id, agentId: agent.id, statement: "a legal claim", domainContext: "meta",
      kind: "empirical", falsifier: "a concrete counterexample would refute this",
    });
    expect(res.statusCode, res.body).toBe(201);

    expect(gatedWrites().get({ entity: "Claim", outcome: "allowed" })).toBe(before + 1);
  });

  it("counts a refused gated write on the same denominator, so a rate is computable", async () => {
    const { post, problem, claim } = await ctx("rate");
    const a = await claim("goal");
    const b = await claim("premise");
    const before = gatedWrites().get({ entity: "JustificationSet", outcome: "refused" });

    await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });

    expect(gatedWrites().get({ entity: "JustificationSet", outcome: "refused" })).toBe(before + 1);
  });

  it("does NOT count an ungated write — the denominator must mean something", async () => {
    const { post } = await ctx("ungated");
    const before = gatedWrites().get({ entity: "Work", outcome: "allowed" });

    expect((await post("/works", { kind: "book", title: "ungated", language: "en" })).statusCode).toBe(201);

    expect(gatedWrites().get({ entity: "Work", outcome: "allowed" })).toBe(before);
  });

  it("exposes the series on /metrics, one per law that has fired", async () => {
    const { post, get, problem, claim } = await ctx("scrape");
    const a = await claim("goal");
    const b = await claim("premise");
    await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });

    const body = (await get("/metrics")).body as string;
    expect(body).toContain("frame_law_refusals_total");
    expect(body).toContain(LAW_REGISTRY["VISION:methodic-doubt"].metric);
    expect(body).toContain("frame_gated_writes_total");
  });

  it("label cardinality is bounded to the law registry — never per claim or per tenant", async () => {
    // The standard way a metrics endpoint becomes an outage. Per-claim detail
    // belongs in findings and the audit log, which are queryable; a counter is
    // not a database.
    const { post, problem, claim } = await ctx("cardinality");
    const a = await claim("goal");
    for (const s of ["p1", "p2", "p3"]) {
      const b = await claim(s);
      await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });
    }

    const body = (await get_metrics()) as string;
    const series = body.split("\n").filter((l) => l.startsWith("frame_law_refusals_total{"));
    for (const line of series) {
      expect(line, "a claim id must never appear as a label value").not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    }
  });

  it("a refusal emits one structured record carrying law, rule, remediation and request id", async () => {
    // Asserted on the logger rather than on stdout: pino writes through
    // sonic-boom straight to fd 1, so intercepting process.stdout.write proves
    // nothing about whether the record was emitted. The contract is the SHAPE
    // of the record — that is what an operator greps and what a log pipeline
    // indexes.
    const { post, problem, claim } = await ctx("logline");
    const a = await claim("goal");
    const b = await claim("premise");

    const seen: Record<string, unknown>[] = [];
    const spy = vi.spyOn(log, "info").mockImplementation(((obj: unknown) => {
      if (obj && typeof obj === "object") seen.push(obj as Record<string, unknown>);
      return undefined;
    }) as never);
    try {
      await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });
    } finally {
      spy.mockRestore();
    }

    const refusal = seen.find((r) => r.event === "enforcement.refused");
    expect(refusal, "a refusal must produce one structured record").toBeTruthy();
    expect(refusal!.law).toBe("VISION:methodic-doubt");
    expect(refusal!.rule).toBe("session-required");
    expect(refusal!.remediation).toBe("dispose_claim");
    expect(refusal!.status).toBe(422);
    // The request id already on the envelope's `instance`, so a refusal in the
    // logs joins to the request that caused it.
    expect(refusal!.requestId, "must join to the request").toBeTruthy();
  });

  it("the hook never turns a refusal into a fault", async () => {
    // The classic observability own-goal: instrumentation that throws converts
    // a clean 422 into a 500. Telemetry observes the contract; it never shapes it.
    const { post, problem, claim } = await ctx("no-fault");
    const a = await claim("goal");
    const b = await claim("premise");
    const counter = refusals();
    const brokenInc = () => {
      throw new Error("metrics backend exploded");
    };
    const saved = counter.inc.bind(counter);
    (counter as any).inc = brokenInc;
    try {
      const res = await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id] });
      expect(res.statusCode, "a broken counter must not change the response").toBe(422);
      expect(res.json().code).toBe("ER:VAL");
    } finally {
      (counter as any).inc = saved;
    }
  });
});

async function get_metrics(): Promise<string> {
  const { app } = await getRouteHarness();
  return (await app.inject({ method: "GET", url: "/metrics" })).body as string;
}
