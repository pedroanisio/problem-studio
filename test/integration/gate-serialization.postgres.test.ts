// TDD (red) — S3: the FRAME gates are read-then-write under READ COMMITTED.
//
// Every request already runs inside ONE transaction (withTenant → db.transaction,
// src/generated/db.ts). What is missing is mutual exclusion: two concurrent
// transactions on the SAME problem each read the justification graph, each find
// themselves acyclic, and each commit. Neither ETag is stale — the writes touch
// DIFFERENT rows — so ADR-0020's row-level OCC cannot see it. The invariant is
// satisfied by timing, not by the system.
//
// The race is real concurrency, so it is proved against real Postgres. pg-mem
// parses `FOR UPDATE` but implements no locking, so a pg-mem "proof" here would
// be theatre.
//
//   REAL_POSTGRES_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres \
//     npx vitest run test/integration/gate-serialization.postgres.test.ts
import { randomUUID, createHmac } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

import { describeRealPostgres, realPostgresUrl } from "../_helpers/real-postgres.js";

const TEST_AUTH_SECRET = "problem-studio-route-harness-secret";

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function signLocalBearer(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", TEST_AUTH_SECRET).update(`local.${body}`).digest("hex");
  return `local.${body}.${signature}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describeRealPostgres("S3 — concurrent gated writes cannot both pass", () => {
  const baseUrl = realPostgresUrl as string;
  const databaseName = `problem_studio_gates_${randomUUID().replaceAll("-", "")}`;
  let databaseUrl: string;
  let pool: Pool;
  let app: any;
  let headers: Record<string, string>;
  let priorSkipAppRole: string | undefined;

  beforeAll(async () => {
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
    databaseUrl = databaseUrlFor(baseUrl, databaseName);

    const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
    await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
    await migrationPool.end();

    // The app must not try to SET ROLE (that role exists only in the RLS suite).
    // Captured and restored in afterAll: leaving it set would silently disable
    // the app-role path for any suite that runs afterwards in this process.
    priorSkipAppRole = process.env.SPECFORGE_SKIP_APP_ROLE;
    process.env.SPECFORGE_SKIP_APP_ROLE = "1";
    process.env.AUTH_ACCESS_TOKEN_SECRET = TEST_AUTH_SECRET;
    delete process.env.JWKS_URI;
    delete process.env.OIDC_ISSUER_URL;
    delete process.env.OAUTH_AUDIENCE;

    pool = new Pool({ connectionString: databaseUrl, max: 10 });
    (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__ = pool;

    const now = new Date();
    await pool.query(
      'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["t-gates", "Gate tenant", "active", "test", now, now],
    );
    await pool.query(
      'INSERT INTO "memberships" ("id","tenant_id","user_id","role","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
      ["m-gates", "t-gates", "u-gates", "admin", now, now],
    );

    const mod = await import("../../src/generated/buildApp.js");
    app = await mod.buildApp({ log: false, pool });
    await app.ready();

    const iat = Math.floor(Date.now() / 1000);
    headers = {
      authorization:
        "Bearer " +
        signLocalBearer({
          sub: "u-gates",
          tenant_id: "t-gates",
          role: "researcher",
          roles: ["researcher", "admin"],
          iat,
          exp: iat + 3600,
        }),
    };
  }, 60_000);

  afterAll(async () => {
    if (priorSkipAppRole === undefined) delete process.env.SPECFORGE_SKIP_APP_ROLE;
    else process.env.SPECFORGE_SKIP_APP_ROLE = priorSkipAppRole;
    await app?.close();
    await pool?.end();
    delete (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__;
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [databaseName],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
  }, 60_000);

  // The session + disposition fixtures make this suite request-heavy; without
  // this the rate limiter, not the lock, decides the last assertion.
  beforeEach(() => __resetRateLimit());

  const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers, payload });

  /** A problem with two claims — the smallest graph that can hold a cycle. */
  async function twoClaimProblem(label: string) {
    const problem = (await post("/problems", { title: `gate ${label}`, domain: "occ", target: "t" })).json();
    const agent = (await post("/agents", { name: `gate-agent-${label}`, type: "ai_model" })).json();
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
    const a = await claim(`A ${label}`);
    const b = await claim(`B ${label}`);
    // ADR-0021: a premise-bearing write must declare a session in which the
    // premise is accepted. The subject here is the RACE, not the premise gate,
    // so both directions are pre-accepted — otherwise the first refusal would
    // be `session-required` and the cycle would never be reached.
    const fs = (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: agent.id,
        formalizationLevel: "FL-2",
        startedAt: "2026-01-01T00:00:00.000Z",
      })
    ).json();
    for (const claimId of [a.id, b.id]) {
      const res = await post("/session-assessments", { frameSessionId: fs.id, claimId, disposition: "accepted" });
      expect(res.statusCode, res.body).toBe(201);
    }
    return { problem, a, b, frameSessionId: fs.id as string };
  }

  it("the problem lock actually serializes — a second holder blocks until the first commits", async () => {
    // The primitive the fix rests on. If this does not block, nothing above it
    // can be exclusive, and every other assertion here is decoration.
    const { problem } = await twoClaimProblem("lock");
    const LOCK = 'SELECT "id" FROM "problems" WHERE "id" = $1 FOR UPDATE';

    const t1 = await pool.connect();
    const t2 = await pool.connect();
    try {
      await t1.query("BEGIN");
      await t2.query("BEGIN");
      await t1.query(LOCK, [problem.id]);

      const t2Lock = t2.query(LOCK, [problem.id]);
      const outcome = await Promise.race([
        t2Lock.then(() => "acquired"),
        sleep(400).then(() => "blocked"),
      ]);
      expect(outcome, "a second transaction must not hold the problem lock concurrently").toBe("blocked");

      await t1.query("COMMIT");
      await t2Lock; // released → acquires
      await t2.query("COMMIT");
    } finally {
      t1.release();
      t2.release();
    }
  }, 30_000);

  it("two concurrent justification sets that jointly form a cycle: exactly one survives", async () => {
    // Each write is acyclic ON ITS OWN. Together they close A → B → A.
    // Under READ COMMITTED with no mutual exclusion both read an empty graph,
    // both validate, and both commit — the ledger ends up with a cycle it
    // refuses to accept from any single writer.
    const { problem, a, b, frameSessionId } = await twoClaimProblem("cycle");
    const set = (claimId: string, member: string) =>
      post("/justification-sets", {
        problemId: problem.id,
        claimId,
        members: [member],
        frameSessionId,
      });

    const [first, second] = await Promise.all([set(a.id, b.id), set(b.id, a.id)]);
    const statuses = [first.statusCode, second.statusCode].sort();

    expect(statuses, `${first.body} | ${second.body}`).toEqual([201, 422]);

    // And the surviving graph must be acyclic: exactly one edge, not two.
    const rows = await pool.query('SELECT "claim_id", "members" FROM "justification_sets" WHERE "problem_id" = $1', [
      problem.id,
    ]);
    expect(rows.rows.length).toBe(1);
  }, 30_000);

  it("the refusal is the acyclicity gate, not a lock timeout", async () => {
    const { problem, a, b, frameSessionId } = await twoClaimProblem("refusal");
    const set = (claimId: string, member: string) =>
      post("/justification-sets", { problemId: problem.id, claimId, members: [member], frameSessionId });

    const [first, second] = await Promise.all([set(a.id, b.id), set(b.id, a.id)]);
    const loser = first.statusCode === 201 ? second : first;

    const body = loser.json();
    expect(body.violations?.[0]?.rule).toBe("justification-acyclic");
    expect(body.law).toBe("C5");
  }, 30_000);

  it("writes to DIFFERENT problems still run concurrently — the lock is per-problem", async () => {
    // A global lock would also pass the tests above while destroying throughput.
    // The serialization domain is the problem, because that is where the
    // invariant lives.
    const one = await twoClaimProblem("par-1");
    const two = await twoClaimProblem("par-2");

    const [r1, r2] = await Promise.all([
      post("/justification-sets", {
        problemId: one.problem.id, claimId: one.a.id, members: [one.b.id], frameSessionId: one.frameSessionId,
      }),
      post("/justification-sets", {
        problemId: two.problem.id, claimId: two.a.id, members: [two.b.id], frameSessionId: two.frameSessionId,
      }),
    ]);

    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
  }, 30_000);
});

describe.skipIf(realPostgresUrl)("S3 — concurrent gated writes (skipped)", () => {
  it("requires REAL_POSTGRES_DATABASE_URL — pg-mem implements no locking, so it cannot prove this", () => {
    expect(realPostgresUrl).toBeUndefined();
  });
});
