// TDD (red) — S3, the parts observable without real concurrency.
//
// The integration proof lives in test/integration/gate-serialization.postgres.test.ts
// (pg-mem parses FOR UPDATE but implements no locking, so it cannot prove
// exclusion). What CAN be pinned here is the half that a reader cannot verify by
// staring at Postgres: that the lock is taken, and that it is taken BEFORE the
// gate reads the graph. A lock acquired after the read protects nothing.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

/** Record every SQL statement issued while `fn` runs. */
async function captureSql<T>(fn: () => Promise<T>): Promise<{ result: T; sql: string[] }> {
  const { pool } = await getRouteHarness();
  const original = pool.query.bind(pool);
  const sql: string[] = [];
  pool.query = async (...args: unknown[]) => {
    const first = args[0];
    const text = typeof first === "string" ? first : (first as { text?: string })?.text;
    if (typeof text === "string") sql.push(text);
    return original(...(args as [unknown]));
  };
  try {
    return { result: await fn(), sql };
  } finally {
    pool.query = original;
  }
}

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

  const problem = (await post("/problems", { title: `lock ${sub}`, domain: "occ", target: "t" })).json();
  const agent = (await post("/agents", { name: `lock-agent-${sub}`, type: "ai_model" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: agent.id,
        statement,
        domainContext: "occ",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      })
    ).json();

  /** ADR-0021: a premise-bearing write must declare a session in which every
   *  member is 'accepted'. These tests are about the LOCK, not the gate, so the
   *  gate is satisfied up front. */
  const acceptedSession = async (...claimIds: string[]) => {
    const fs = (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt: "2026-01-01T00:00:00.000Z",
      })
    ).json();
    for (const claimId of claimIds) {
      await post("/session-assessments", { frameSessionId: fs.id, claimId, disposition: "accepted" });
    }
    return fs;
  };

  return { post, patch, problem, agent, claim, acceptedSession };
}

const isProblemLock = (text: string) => /for update/i.test(text) && /problems/i.test(text);

describe("S3 — the problem lock is taken on gated writes", () => {
  it("a justification-set create locks the problem", async () => {
    const { post, problem, claim, acceptedSession } = await ctx("js-create");
    const a = await claim("A locks");
    const b = await claim("B locks");
    const fs = await acceptedSession(b.id);

    const { result, sql } = await captureSql(() =>
      post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id], frameSessionId: fs.id }),
    );

    expect(result.statusCode, result.body).toBe(201);
    expect(sql.some(isProblemLock), "expected SELECT ... FROM problems ... FOR UPDATE").toBe(true);
  });

  it("the lock precedes the gate's read — a lock taken after the read protects nothing", async () => {
    const { post, problem, claim, acceptedSession } = await ctx("js-order");
    const a = await claim("A order");
    const b = await claim("B order");
    const fs = await acceptedSession(b.id);

    const { sql } = await captureSql(() =>
      post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id], frameSessionId: fs.id }),
    );

    const lockAt = sql.findIndex(isProblemLock);
    // The acyclicity gate reads the problem's justification sets.
    const readAt = sql.findIndex((t) => /from "justification_sets"/i.test(t) && /select/i.test(t));

    expect(lockAt, "no problem lock was issued").toBeGreaterThanOrEqual(0);
    expect(readAt, "the acyclicity gate never read justification_sets").toBeGreaterThanOrEqual(0);
    expect(lockAt, "the lock must be acquired BEFORE the gate reads").toBeLessThan(readAt);
  });

  it("a depends_on relationship create locks the problem", async () => {
    const { post, problem, claim, acceptedSession } = await ctx("rel-create");
    const a = await claim("A rel");
    const b = await claim("B rel");
    const fs = await acceptedSession(b.id);

    const { result, sql } = await captureSql(() =>
      post("/claim-relationships", {
        problemId: problem.id,
        fromClaimId: a.id,
        toClaimId: b.id,
        type: "depends_on",
        frameSessionId: fs.id,
      }),
    );

    expect(result.statusCode, result.body).toBe(201);
    expect(sql.some(isProblemLock)).toBe(true);
  });

  it("a justification-set update locks the problem", async () => {
    const { post, patch, problem, claim, acceptedSession } = await ctx("js-update");
    const a = await claim("A upd");
    const b = await claim("B upd");
    const c = await claim("C upd");
    const fs = await acceptedSession(b.id, c.id);
    const set = (
      await post("/justification-sets", { problemId: problem.id, claimId: a.id, members: [b.id], frameSessionId: fs.id })
    ).json();

    const { result, sql } = await captureSql(() =>
      patch(`/justification-sets/${set.id}`, { members: [c.id], frameSessionId: fs.id }),
    );

    expect(result.statusCode, result.body).toBe(200);
    expect(sql.some(isProblemLock)).toBe(true);
  });

  it("an ungated write does NOT lock the problem — the lock is scoped to gated writes", async () => {
    // Locking every write would serialize the whole problem for no invariant.
    const { post } = await ctx("ungated");

    const { result, sql } = await captureSql(() =>
      post("/works", { kind: "book", title: "Ungated work", language: "en" }),
    );

    expect(result.statusCode, result.body).toBe(201);
    expect(sql.some(isProblemLock)).toBe(false);
  });
});
