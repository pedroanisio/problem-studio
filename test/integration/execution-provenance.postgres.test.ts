// ADR-0033 — the evidence→execution link, proved where it is actually enforced.
//
// `evidence.trial_id` is a foreign key with `ON DELETE SET NULL`. That is a
// DATABASE guarantee, and the pg-mem harness states plainly that it does not
// model one: *"FK/CHECK constraints are intentionally NOT modeled"*
// (test/_helpers/httpHarness.ts). So the route suite can prove the column is
// accepted, scoped and linted — and cannot prove the one property that makes it
// safe to add: that deleting a trial does not take the evidence with it.
//
// Why SET NULL and not CASCADE, since that is the decision this file defends:
// evidence is the record that something was believed on a basis. Deleting the
// basis must not erase the belief — it must leave a row whose provenance is now
// empty, which the sweep then reports as unlinked. Cascading would delete the
// claim's support silently, which is the failure mode ADR-0011 already rejected
// for voided evidence ("a bad harness does not make true mathematics false").
import { randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { describeRealPostgres, realPostgresUrl } from "../_helpers/real-postgres.js";

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}
const quoteIdentifier = (v: string) => `"${v.replaceAll('"', '""')}"`;

describeRealPostgres("ADR-0033 — evidence outlives the execution it names", () => {
  const baseUrl = realPostgresUrl as string;
  const databaseName = `problem_studio_xprov_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let problemId: string;
  let agentId: string;
  let claimId: string;

  beforeAll(async () => {
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
    const databaseUrl = databaseUrlFor(baseUrl, databaseName);

    const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
    await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
    await migrationPool.end();

    pool = new Pool({ connectionString: databaseUrl, max: 5 });
    problemId = randomUUID();
    agentId = randomUUID();
    claimId = randomUUID();

    await pool.query(
      'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,now(),now())',
      ["t-xp", "Execution-provenance tenant", "active", "test"],
    );
    await pool.query(
      `INSERT INTO "problems" ("id","tenant_id","title","domain","target","created_at","updated_at","version")
       VALUES ($1,'t-xp','execution provenance','xp','t',now(),now(),1)`,
      [problemId],
    );
    await pool.query(
      `INSERT INTO "agents" ("id","tenant_id","name","type","status","created_at","updated_at","version")
       VALUES ($1,'t-xp','xp-agent','ai_model','active',now(),now(),1)`,
      [agentId],
    );
    await pool.query(
      `INSERT INTO "claims" ("id","tenant_id","problem_id","agent_id","statement","domain_context","kind",
         "quality_status","lifecycle_phase","lifecycle_status","confidence_level","falsifier","created_at","updated_at","version")
       VALUES ($1,'t-xp',$2,$3,'a claim resting on a run','xp','empirical','ASR','ACT','asserted','moderate',
               'a concrete counterexample would refute this',now(),now(),1)`,
      [claimId, problemId, agentId],
    );
  }, 90_000);

  afterAll(async () => {
    await pool?.end();
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [databaseName],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
  }, 60_000);

  async function insertTrial(): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO "trials" ("id","tenant_id","problem_id","agent_id","timestamp","strategy","execution",
         "outcome","created_at","updated_at","version")
       VALUES ($1,'t-xp',$2,$3,now(),
               '{"type":"ST:SEA","description":"raw","basis":"SB:HEU","novelty":"NV:NEW"}'::jsonb,
               '{"stepsCompleted":1,"stepsTotal":1,"haltedReason":"HR:CMP","steps":[]}'::jsonb,
               'TO:PAR',now(),now(),1)`,
      [id, problemId, agentId],
    );
    return id;
  }

  async function insertEvidence(trialId: string | null): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO "evidence" ("id","tenant_id","problem_id","claim_id","kind","evidence_type","strength",
         "lifecycle","supports","note","trial_id","added_by_agent_id","added_at","version")
       VALUES ($1,'t-xp',$2,$3,'derivation','E:CMP','checked','valid',true,'a computation',$4,$5,now(),1)`,
      [id, problemId, claimId, trialId, agentId],
    );
    return id;
  }

  it("THE POINT: deleting a trial empties the link and KEEPS the evidence", async () => {
    const trialId = await insertTrial();
    const evidenceId = await insertEvidence(trialId);

    await pool.query('DELETE FROM "trials" WHERE "id" = $1', [trialId]);

    const { rows } = await pool.query('SELECT "id","trial_id" FROM "evidence" WHERE "id" = $1', [evidenceId]);
    expect(rows.length, "the evidence row must survive its trial").toBe(1);
    expect(rows[0].trial_id, "and its provenance is now empty, not fabricated").toBeNull();
  });

  it("the foreign key refuses a trial id that does not exist", async () => {
    // The application check (STRICT reference) runs first and is the one an
    // agent sees. This proves the database holds the same line for anything
    // writing around the API — the posture ADR-0029 established for evidence
    // existence, applied to provenance.
    await expect(insertEvidence(randomUUID())).rejects.toThrow(/foreign key|violates/i);
  });

  it("accepts evidence with no execution at all", async () => {
    // Nullable by design: a hand derivation, an import or a pinned citation has
    // no run behind it. The column is a link, never a requirement.
    await expect(insertEvidence(null)).resolves.toBeTruthy();
  });

  it("a trial carries its canary battery through the database unchanged", async () => {
    // `canaries` is jsonb; the Zod schema shapes it on the way in. This proves
    // the round trip, so the lint reads what the agent wrote.
    const id = randomUUID();
    await pool.query(
      `INSERT INTO "trials" ("id","tenant_id","problem_id","agent_id","timestamp","strategy","execution",
         "outcome","canaries","created_at","updated_at","version")
       VALUES ($1,'t-xp',$2,$3,now(),
               '{"type":"ST:SEA","description":"raw","basis":"SB:HEU","novelty":"NV:NEW"}'::jsonb,
               '{"stepsCompleted":1,"stepsTotal":1,"haltedReason":"HR:CMP","steps":[]}'::jsonb,
               'TO:PAR',
               '[{"name":"accepts known-good","direction":"accept","passed":true},
                 {"name":"rejects known-bad","direction":"reject","passed":true}]'::jsonb,
               now(),now(),1)`,
      [id, problemId, agentId],
    );

    const { rows } = await pool.query('SELECT "canaries" FROM "trials" WHERE "id" = $1', [id]);
    expect(rows[0].canaries).toHaveLength(2);
    expect(rows[0].canaries.map((c: { direction: string }) => c.direction).sort()).toEqual(["accept", "reject"]);
  });
});
