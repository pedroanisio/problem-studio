// TDD (red) — A9: every FRAME law is enforced by the application and nothing
// else.
//
// A8 proved the detector catches a bypass. Catching is not preventing: the
// illegal row is written, lives in the ledger, and is reported as fact until
// somebody runs reconciliation. For the rules a database can hold on its own,
// that window should not exist.
//
// **Strictly weaker than the application gate, and documented as a backstop.**
// The database checks EXISTENCE — is there any admissible supporting evidence at
// all — not type, not strength, not the verification record. Duplicating the
// grammar the application owns in PL/pgSQL would give two authorities that drift
// (risk R-2 again, in a place where the drift is invisible to TypeScript).
// Precedent: `claims_problem_canonical_hash_uniq`, which the factory calls "the
// backstop in real Postgres" while doing the richer check itself.
//
// They must be **DEFERRABLE INITIALLY DEFERRED** constraint triggers, not
// ordinary ones. Every legitimate writer creates the claim before its evidence —
// the demo cloner does it by FK order, and the API does it across requests — so
// a trigger firing per statement would refuse the honest path and admit nothing.
// Deferred to commit, the check sees the final state of the transaction, which
// is also what the law is actually about.
//
//   REAL_POSTGRES_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres \
//     npx vitest run test/integration/database-backstops.postgres.test.ts
import { randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LAW_IDS, LAW_REGISTRY } from "../../src/domain/laws.js";

const realPostgresUrl = process.env.REAL_POSTGRES_DATABASE_URL;

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}
const quoteIdentifier = (v: string) => `"${v.replaceAll('"', '""')}"`;

const suite = realPostgresUrl ? describe : describe.skip;

suite("A9 — database backstops", () => {
  const baseUrl = realPostgresUrl as string;
  const databaseName = `problem_studio_backstop_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let problemId: string;
  let agentId: string;

  beforeAll(async () => {
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
    const databaseUrl = databaseUrlFor(baseUrl, databaseName);

    const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
    // The acceptance criterion "every legitimate write path still runs" starts
    // here: a migration chain that cannot apply is a backstop nobody can deploy.
    await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
    await migrationPool.end();

    pool = new Pool({ connectionString: databaseUrl, max: 5 });
    problemId = randomUUID();
    agentId = randomUUID();
    await pool.query(
      'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,now(),now())',
      ["t-bs", "Backstop tenant", "active", "test"],
    );
    await pool.query(
      `INSERT INTO "problems" ("id","tenant_id","title","domain","target","created_at","updated_at","version")
       VALUES ($1,'t-bs','backstops','bs','t',now(),now(),1)`,
      [problemId],
    );
    await pool.query(
      `INSERT INTO "agents" ("id","tenant_id","name","type","status","created_at","updated_at","version")
       VALUES ($1,'t-bs','bs-agent','ai_model','active',now(),now(),1)`,
      [agentId],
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

  const insertClaimSql = `
    INSERT INTO "claims" ("id","tenant_id","problem_id","agent_id","statement","domain_context","kind",
      "quality_status","lifecycle_phase","lifecycle_status","confidence_level","falsifier","created_at","updated_at","version")
    VALUES ($1,'t-bs',$2,$3,$4,'bs','empirical',$5,$6,$7,'moderate','a concrete counterexample would refute this',now(),now(),1)`;

  const insertEvidenceSql = `
    INSERT INTO "evidence" ("id","tenant_id","problem_id","claim_id","kind","evidence_type","strength",
      "lifecycle","supports","note","added_by_agent_id","added_at","version")
    VALUES ($1,'t-bs',$2,$3,'derivation',$4,'checked',$5,$6,'bs',$7,now(),1)`;

  /** A claim inserted on its own, in autocommit — the raw bypass A8 writes. */
  const rawClaim = (status: string, phase = "ACT", lifecycle = "asserted") =>
    pool.query(insertClaimSql, [randomUUID(), problemId, agentId, `raw ${status}`, status, phase, lifecycle]);

  describe("VRF and DRV require some admissible support to exist", () => {
    it("REFUSES a raw VRF claim with no evidence at all", async () => {
      // The A8 bypass that A9 turns from detectable into impossible.
      await expect(rawClaim("VRF", "ACT", "proven")).rejects.toThrow(/claim_requires_supporting_evidence/);
    });

    it("REFUSES a raw DRV claim with no evidence at all", async () => {
      await expect(rawClaim("DRV")).rejects.toThrow(/claim_requires_supporting_evidence/);
    });

    it("REFUSES a VRF claim whose only evidence is VOIDED", async () => {
      // Voiding is terminal (ADR-0011). A voided row is not support, so a claim
      // resting on nothing else has nothing else.
      const claimId = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(insertClaimSql, [claimId, problemId, agentId, "voided only", "VRF", "ACT", "proven"]);
        await client.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:PRF", "voided", true, agentId]);
        await expect(client.query("COMMIT")).rejects.toThrow(/claim_requires_supporting_evidence/);
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    });

    it("REFUSES a VRF claim whose only evidence CONTRADICTS it", async () => {
      const claimId = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(insertClaimSql, [claimId, problemId, agentId, "contra only", "VRF", "ACT", "proven"]);
        await client.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:CTR", "valid", false, agentId]);
        await expect(client.query("COMMIT")).rejects.toThrow(/claim_requires_supporting_evidence/);
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    });

    it("ACCEPTS a VRF claim whose evidence arrives LATER IN THE SAME TRANSACTION", async () => {
      // The acceptance criterion this whole design turns on. Every legitimate
      // writer creates the claim before its evidence — the demo cloner does it
      // by FK order — so an immediate trigger would refuse the honest path.
      // Deferred to commit, the check sees the transaction's final state.
      const claimId = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(insertClaimSql, [claimId, problemId, agentId, "clone order", "VRF", "ACT", "proven"]);
        await client.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:PRF", "valid", true, agentId]);
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      const { rows } = await pool.query('SELECT "quality_status" FROM "claims" WHERE "id" = $1', [claimId]);
      expect(rows[0].quality_status).toBe("VRF");
    });

    it("ACCEPTS the API's order: assert first, add evidence, then promote", async () => {
      const claimId = randomUUID();
      await pool.query(insertClaimSql, [claimId, problemId, agentId, "api order", "ASR", "ACT", "asserted"]);
      await pool.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:PRF", "valid", true, agentId]);
      await pool.query('UPDATE "claims" SET "quality_status" = $1 WHERE "id" = $2', ["VRF", claimId]);

      const { rows } = await pool.query('SELECT "quality_status" FROM "claims" WHERE "id" = $1', [claimId]);
      expect(rows[0].quality_status).toBe("VRF");
    });

    it("REFUSES a PROMOTION to VRF when nothing supports it", async () => {
      const claimId = randomUUID();
      await pool.query(insertClaimSql, [claimId, problemId, agentId, "bad promo", "ASR", "ACT", "asserted"]);

      await expect(
        pool.query('UPDATE "claims" SET "quality_status" = $1 WHERE "id" = $2', ["VRF", claimId]),
      ).rejects.toThrow(/claim_requires_supporting_evidence/);
    });

    it("leaves unproved statuses alone", async () => {
      for (const status of ["ASR", "CNJ", "OPN", "UNK", "RCL"]) {
        await expect(rawClaim(status)).resolves.toBeTruthy();
      }
    });
  });

  describe("RFT requires something contrary to exist", () => {
    it("REFUSES a raw RFT claim with no contrary evidence", async () => {
      await expect(rawClaim("RFT", "SUP", "refuted")).rejects.toThrow(/claim_requires_contrary_evidence/);
    });

    it("REFUSES an RFT claim whose only evidence SUPPORTS it", async () => {
      const claimId = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(insertClaimSql, [claimId, problemId, agentId, "rft supported", "RFT", "SUP", "refuted"]);
        await client.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:PRF", "valid", true, agentId]);
        await expect(client.query("COMMIT")).rejects.toThrow(/claim_requires_contrary_evidence/);
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    });

    it("ACCEPTS an RFT claim with contrary evidence in the same transaction", async () => {
      const claimId = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(insertClaimSql, [claimId, problemId, agentId, "rft ok", "RFT", "SUP", "refuted"]);
        await client.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:CTR", "valid", false, agentId]);
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      const { rows } = await pool.query('SELECT "quality_status" FROM "claims" WHERE "id" = $1', [claimId]);
      expect(rows[0].quality_status).toBe("RFT");
    });
  });

  describe("the backstop is STRICTLY WEAKER than the gate — by design", () => {
    it("ACCEPTS weak evidence the application gate would refuse", async () => {
      // E:HEU does not qualify a claim for VRF; the application says so and this
      // does not. The database checks EXISTENCE, never the grammar the
      // application owns — two authorities on evidence GRADE would drift, and
      // the drift would be invisible to TypeScript.
      const claimId = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(insertClaimSql, [claimId, problemId, agentId, "weak", "VRF", "ACT", "proven"]);
        await client.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:HEU", "valid", true, agentId]);
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      const { rows } = await pool.query('SELECT "quality_status" FROM "claims" WHERE "id" = $1', [claimId]);
      expect(rows[0].quality_status, "the database admits what only reconciliation can catch").toBe("VRF");
    });

    it("ACCEPTS a VRF claim with no verification record", async () => {
      // C2's second clause needs a `verifications` row. The backstop does not
      // reach it, which is exactly why the detector still has work to do.
      const claimId = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(insertClaimSql, [claimId, problemId, agentId, "unverified", "VRF", "ACT", "proven"]);
        await client.query(insertEvidenceSql, [randomUUID(), problemId, claimId, "E:PRF", "valid", true, agentId]);
        await client.query("COMMIT");
      } finally {
        client.release();
      }
      const { rows } = await pool.query('SELECT "quality_status" FROM "claims" WHERE "id" = $1', [claimId]);
      expect(rows[0].quality_status).toBe("VRF");
    });
  });

  describe("I2 — existing deployments are not held hostage", () => {
    it("a legacy unsupported VRF row can still be UPDATED on other columns", async () => {
      // The decision I2 turns on: a deployment may already hold rows these
      // triggers would refuse, and if the trigger fired on every write to them,
      // it would block the very corrections needed to clean them up.
      //
      // The check runs only when the status is BECOMING one of the gated values
      // — on insert, or on an update that CHANGES quality_status. A legacy row
      // is grandfathered by construction, and cannot newly become unsupported.
      const claimId = randomUUID();
      await pool.query("SET session_replication_role = replica");
      await pool.query(insertClaimSql, [claimId, problemId, agentId, "legacy bad", "VRF", "ACT", "proven"]);
      await pool.query("SET session_replication_role = origin");

      // The sweep marks it dirty; reconciliation stamps updated_at. Neither
      // touches quality_status, and neither may be refused.
      await expect(
        pool.query('UPDATE "claims" SET "dirty" = true, "updated_at" = now() WHERE "id" = $1', [claimId]),
      ).resolves.toBeTruthy();
    });

    it("and can be CORRECTED — demotion is never blocked", async () => {
      const claimId = randomUUID();
      await pool.query("SET session_replication_role = replica");
      await pool.query(insertClaimSql, [claimId, problemId, agentId, "legacy fix", "VRF", "ACT", "proven"]);
      await pool.query("SET session_replication_role = origin");

      // Exactly what reconciliation does under the enforcing posture.
      await pool.query('UPDATE "claims" SET "quality_status" = $1 WHERE "id" = $2', ["OPN", claimId]);

      const { rows } = await pool.query('SELECT "quality_status" FROM "claims" WHERE "id" = $1', [claimId]);
      expect(rows[0].quality_status).toBe("OPN");
    });
  });

  describe("the registry says which laws are held, and how completely", () => {
    it("declares the backstop on C2 and names its constraint", async () => {
      const backstop = LAW_REGISTRY["C2"].backstop;
      expect(backstop, "C2 now has a database backstop").not.toBeNull();
      expect(backstop!.constraint).toBe("claims_evidence_backstop");
      expect(backstop!.scope, "existence is not the whole law").toBe("partial");
    });

    it("still reports ZERO fully-held laws — a partial backstop is not coverage", async () => {
      // The number that keeps this honest. Four laws now have a constraint and
      // not one of them is held completely: the database checks existence, the
      // application checks grade, strength and the verification record.
      const { lawCoverage } = await import("../../src/domain/laws.js");
      const coverage = lawCoverage();
      expect(coverage.fullBackstops).toBe(0);
      expect(coverage.withBackstop).toBeGreaterThanOrEqual(4);
      expect(coverage.total).toBe(LAW_IDS.length);
    });
  });
});
