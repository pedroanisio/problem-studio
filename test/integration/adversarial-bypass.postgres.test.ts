// A8 — the adversarial bypass suite.
//
// **The only honest test of a bypass detector is a bypass.**
//
// Every conformance test so far builds its divergence THROUGH the API, by
// finding a legal sequence of writes that leaves an illegal state behind. That
// proves the detector notices the states this system produces on its own. It
// proves nothing at all about the case the detector actually exists for: a
// writer with a database connection, against which the HTTP gates are not a
// control.
//
// So these tests write illegal states with RAW SQL, around every gate, and
// assert reconciliation catches each one. Real Postgres — pg-mem models no
// triggers, no RLS and no constraint behaviour, so a pg-mem "proof" here would
// be exactly the theatre this plan exists to remove. Pattern from
// tenant-rls.postgres.test.ts.
//
// A detection nobody can see is a detection nobody acts on, so the second
// section asserts a bypass is visible in every instrument:
//
//   * the finding      (A5, persisted, with an age)
//   * the state view   (A6, GET /system/state)
//   * the counter      (A2/A5, frame_conformance_findings_total)
//   * the audit row    (A3, systemActor 'reconcile') when a run acts
//
// The third section is the negative, and it is half the value: a legally-built
// problem produces ZERO findings. A detector that alarms on everything is not a
// detector, and would make every assertion above meaningless.
//
//   REAL_POSTGRES_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres \
//     npx vitest run test/integration/adversarial-bypass.postgres.test.ts
import { createHmac, randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { DETECTED_LAWS } from "../../src/domain/conformance.js";

const realPostgresUrl = process.env.REAL_POSTGRES_DATABASE_URL;
const TEST_AUTH_SECRET = "problem-studio-route-harness-secret";

function databaseUrlFor(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}
const quoteIdentifier = (v: string) => `"${v.replaceAll('"', '""')}"`;

function signLocalBearer(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", TEST_AUTH_SECRET).update(`local.${body}`).digest("hex");
  return `local.${body}.${signature}`;
}

const suite = realPostgresUrl ? describe : describe.skip;

/**
 * ONE database, ONE app, three tenants — not three databases.
 *
 * `src/generated/db.ts` holds a module-level drizzle singleton bound to the
 * first pool it sees, so a second `buildApp` in the same file silently keeps
 * talking to the first section's database. That is why every existing Postgres
 * suite here has exactly one database per file.
 *
 * Worth recording how that presented, because it is a trap: the later sections
 * reported as **skipped**, not failed. Vitest marks a suite's tests skipped when
 * its `beforeAll` errors, so the summary read "12 passed | 11 skipped" and
 * nothing looked wrong — two thirds of an adversarial suite quietly doing
 * nothing, in the step whose entire purpose is to prove the detector works.
 *
 * Section isolation comes from separate TENANTS instead, which is the stronger
 * boundary anyway: the visibility and clean-case sections assert tenant-scoped
 * counts, so a tenant boundary is exactly what they need.
 */
suite("A8 — the adversarial bypass suite", () => {
  const baseUrl = realPostgresUrl as string;
  const databaseName = `problem_studio_bypass_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;
  let app: any;
  let priorSkipAppRole: string | undefined;

  const T = {
    bypass: { tenant: "t-bypass", headers: {} as Record<string, string>, agentId: "" },
    visible: { tenant: "t-visible", headers: {} as Record<string, string>, agentId: "" },
    clean: { tenant: "t-clean", headers: {} as Record<string, string>, agentId: "" },
  };

  beforeAll(async () => {
    const adminPool = new Pool({ connectionString: databaseUrlFor(baseUrl, "postgres"), max: 1 });
    await adminPool.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
    await adminPool.end();
    const databaseUrl = databaseUrlFor(baseUrl, databaseName);

    const migrationPool = new Pool({ connectionString: databaseUrl, max: 1 });
    await migrate(drizzle(migrationPool), { migrationsFolder: "./drizzle" });
    await migrationPool.end();

    priorSkipAppRole = process.env.SPECFORGE_SKIP_APP_ROLE;
    process.env.SPECFORGE_SKIP_APP_ROLE = "1";
    process.env.AUTH_ACCESS_TOKEN_SECRET = TEST_AUTH_SECRET;
    delete process.env.JWKS_URI;
    delete process.env.OIDC_ISSUER_URL;
    delete process.env.OAUTH_AUDIENCE;

    pool = new Pool({ connectionString: databaseUrl, max: 10 });
    (globalThis as { __SPECFORGE_POOL__?: Pool }).__SPECFORGE_POOL__ = pool;

    const now = new Date();
    for (const key of Object.keys(T) as Array<keyof typeof T>) {
      const tenant = T[key].tenant;
      await pool.query(
        'INSERT INTO "tenants" ("id","name","status","plan","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
        [tenant, `${tenant} tenant`, "active", "test", now, now],
      );
      await pool.query(
        'INSERT INTO "memberships" ("id","tenant_id","user_id","role","created_at","updated_at") VALUES ($1,$2,$3,$4,$5,$6)',
        [`m-${tenant}`, tenant, `u-${tenant}`, "admin", now, now],
      );
    }

    const mod = await import("../../src/generated/buildApp.js");
    app = await mod.buildApp({ log: false, pool });
    await app.ready();

    const iat = Math.floor(Date.now() / 1000);
    for (const key of Object.keys(T) as Array<keyof typeof T>) {
      const tenant = T[key].tenant;
      T[key].headers = {
        authorization:
          "Bearer " +
          signLocalBearer({
            sub: `u-${tenant}`,
            tenant_id: tenant,
            role: "researcher",
            roles: ["researcher", "admin"],
            iat,
            exp: iat + 3600,
          }),
      };
      const agent = await app.inject({
        method: "POST",
        url: "/agents",
        headers: T[key].headers,
        payload: { name: `${tenant}-agent`, type: "ai_model" },
      });
      expect(agent.statusCode, agent.body).toBe(201);
      T[key].agentId = agent.json().id;
    }
  }, 120_000);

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

  beforeEach(() => __resetRateLimit());

  // ── helpers: every raw one goes AROUND a gate ────────────────────────────

  const post = (t: keyof typeof T, url: string, payload: unknown) =>
    app.inject({ method: "POST", url, headers: T[t].headers, payload });
  const get = (t: keyof typeof T, url: string) =>
    app.inject({ method: "GET", url, headers: T[t].headers });

  async function problem(t: keyof typeof T, label: string): Promise<string> {
    const res = await post(t, "/problems", { title: `bypass ${label}`, domain: "adv", target: "t" });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().id;
  }

  async function rawClaim(
    t: keyof typeof T,
    problemId: string,
    over: Partial<{
      qualityStatus: string;
      lifecyclePhase: string;
      lifecycleStatus: string;
      quarantined: boolean;
      minStrength: string | null;
    }> = {},
  ): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO "claims" ("id","tenant_id","problem_id","agent_id","statement","domain_context","kind",
         "quality_status","lifecycle_phase","lifecycle_status","confidence_level","falsifier","quarantined",
         "min_strength","created_at","updated_at","version")
       VALUES ($1,$2,$3,$4,$5,'adv','empirical',$6,$7,$8,'moderate',$9,$10,$11,now(),now(),1)`,
      [
        id,
        T[t].tenant,
        problemId,
        T[t].agentId,
        `raw claim ${id.slice(0, 8)}`,
        over.qualityStatus ?? "ASR",
        over.lifecyclePhase ?? "ACT",
        over.lifecycleStatus ?? "asserted",
        "a concrete counterexample would refute this",
        over.quarantined ?? false,
        over.minStrength ?? null,
      ],
    );
    return id;
  }

  async function rawEvidence(
    t: keyof typeof T,
    problemId: string,
    claimId: string,
    over: Partial<{ evidenceType: string; strength: string; lifecycle: string; supports: boolean }> = {},
  ): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO "evidence" ("id","tenant_id","problem_id","claim_id","kind","evidence_type","strength",
         "lifecycle","supports","note","added_by_agent_id","added_at","version")
       VALUES ($1,$2,$3,$4,'derivation',$5,$6,$7,$8,'raw',$9,now(),1)`,
      [
        id,
        T[t].tenant,
        problemId,
        claimId,
        over.evidenceType ?? "E:PRF",
        over.strength ?? "checked",
        over.lifecycle ?? "valid",
        over.supports ?? true,
        T[t].agentId,
      ],
    );
    return id;
  }

  async function rawVerification(t: keyof typeof T, claimId: string): Promise<void> {
    await pool.query(
      `INSERT INTO "verifications" ("id","tenant_id","claim_id","verified_by_agent_id","verified_at",
         "verification_method","result","confidence_from_verification","version")
       VALUES ($1,$2,$3,$4,now(),'raw',true,'high',1)`,
      [randomUUID(), T[t].tenant, claimId, T[t].agentId],
    );
  }

  async function rawDependsOn(
    t: keyof typeof T,
    problemId: string,
    from: string,
    to: string,
    frameSessionId: string | null,
  ): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO "claim_relationships" ("id","tenant_id","problem_id","from_claim_id","to_claim_id","type",
         "frame_session_id","created_at","updated_at","version")
       VALUES ($1,$2,$3,$4,$5,'depends_on',$6,now(),now(),1)`,
      [id, T[t].tenant, problemId, from, to, frameSessionId],
    );
    return id;
  }

  async function rawJustificationSet(
    t: keyof typeof T,
    problemId: string,
    claimId: string,
    members: string[],
    frameSessionId: string | null,
  ): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO "justification_sets" ("id","tenant_id","problem_id","claim_id","members","frame_session_id",
         "created_at","updated_at","version")
       VALUES ($1,$2,$3,$4,$5,$6,now(),now(),1)`,
      [id, T[t].tenant, problemId, claimId, members, frameSessionId],
    );
    return id;
  }

  /**
   * A claim and its evidence in ONE transaction — the only way a gated status
   * can be written raw since ADR-0029's deferred backstop.
   *
   * That the helper has to exist at all is the result A9 was after: three of the
   * bypasses below stopped being writable and became `rejects.toThrow`.
   */
  async function rawClaimWithEvidence(
    t: keyof typeof T,
    problemId: string,
    claimOver: Parameters<typeof rawClaim>[2],
    evidenceOver: Parameters<typeof rawEvidence>[3],
  ): Promise<string> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const claimId = randomUUID();
      await client.query(
        `INSERT INTO "claims" ("id","tenant_id","problem_id","agent_id","statement","domain_context","kind",
           "quality_status","lifecycle_phase","lifecycle_status","confidence_level","falsifier","quarantined",
           "min_strength","created_at","updated_at","version")
         VALUES ($1,$2,$3,$4,$5,'adv','empirical',$6,$7,$8,'moderate',$9,false,$10,now(),now(),1)`,
        [
          claimId,
          T[t].tenant,
          problemId,
          T[t].agentId,
          `raw claim ${claimId.slice(0, 8)}`,
          claimOver?.qualityStatus ?? "ASR",
          claimOver?.lifecyclePhase ?? "ACT",
          claimOver?.lifecycleStatus ?? "asserted",
          "a concrete counterexample would refute this",
          claimOver?.minStrength ?? null,
        ],
      );
      await client.query(
        `INSERT INTO "evidence" ("id","tenant_id","problem_id","claim_id","kind","evidence_type","strength",
           "lifecycle","supports","note","added_by_agent_id","added_at","version")
         VALUES ($1,$2,$3,$4,'derivation',$5,$6,$7,$8,'raw',$9,now(),1)`,
        [
          randomUUID(),
          T[t].tenant,
          problemId,
          claimId,
          evidenceOver?.evidenceType ?? "E:PRF",
          evidenceOver?.strength ?? "checked",
          evidenceOver?.lifecycle ?? "valid",
          evidenceOver?.supports ?? true,
          T[t].agentId,
        ],
      );
      await client.query("COMMIT");
      return claimId;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const reconcile = async (t: keyof typeof T, problemId: string, posture?: "report" | "enforce") => {
    const res = await post(t, `/problems/${problemId}/reconcile`, posture ? { posture } : {});
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };

  // ── 1. every gate, bypassed ──────────────────────────────────────────────

  describe("a bypass written around every gate is detected", () => {
    // ── what A9's backstop now makes IMPOSSIBLE, not merely detectable ────
    //
    // These three were writable when this suite was first written, and each
    // produced a finding. ADR-0029's deferred constraint trigger closed them:
    // Postgres itself refuses the write. The tests stay — inverted — because a
    // bypass that stopped being possible is the most valuable thing this file
    // can record, and because a regression that reopened one would otherwise
    // look like a passing detector test.

    it("PREVENTED · a VRF claim with NO evidence at all", async () => {
      const p = await problem("bypass", "c2-none");
      await expect(
        rawClaim("bypass", p, { qualityStatus: "VRF", lifecycleStatus: "proven" }),
      ).rejects.toThrow(/claim_requires_supporting_evidence/);
    });

    it("PREVENTED · an RFT claim with no counter-evidence", async () => {
      const p = await problem("bypass", "c2-rft");
      await expect(
        rawClaim("bypass", p, { qualityStatus: "RFT", lifecyclePhase: "SUP", lifecycleStatus: "refuted" }),
      ).rejects.toThrow(/claim_requires_contrary_evidence/);
    });

    it("PREVENTED · a proved claim whose only support is voided", async () => {
      const p = await problem("bypass", "void");
      await expect(
        rawClaimWithEvidence(
          "bypass",
          p,
          { qualityStatus: "VRF", lifecycleStatus: "proven" },
          { evidenceType: "E:PRF", lifecycle: "voided" },
        ),
      ).rejects.toThrow(/claim_requires_supporting_evidence/);
    });

    // ── what remains DETECT-ONLY, and why ─────────────────────────────────
    //
    // The backstop checks EXISTENCE, never grade, strength or the verification
    // record — duplicating that grammar in PL/pgSQL would put a second authority
    // on evidence where the drift is invisible. So these three are still
    // writable, and reconciliation is the only thing that catches them.

    it("DETECT-ONLY · a VRF claim with qualifying evidence but NO verification record", async () => {
      const p = await problem("bypass", "c2-verif");
      const claim = await rawClaimWithEvidence(
        "bypass",
        p,
        { qualityStatus: "VRF", lifecycleStatus: "proven" },
        { evidenceType: "E:PRF" },
      );

      const run = await reconcile("bypass", p);

      expect(run.findings.find((f: any) => f.affectedClaimId === claim).rule).toBe(
        "claim-verification-record",
      );
    });

    it("DETECT-ONLY · a DRV claim whose evidence is too WEAK to derive from", async () => {
      // E:HEU is real supporting evidence, so the trigger admits it. Only the
      // application knows E:HEU cannot carry a DRV.
      const p = await problem("bypass", "c2-drv");
      const claim = await rawClaimWithEvidence(
        "bypass",
        p,
        { qualityStatus: "DRV" },
        { evidenceType: "E:HEU" },
      );

      const run = await reconcile("bypass", p);

      expect(run.findings.find((f: any) => f.affectedClaimId === claim).law).toBe("C2");
    });

    it("DETECT-ONLY · support below the claim's own declared strength floor", async () => {
      const p = await problem("bypass", "strength");
      const claim = await rawClaimWithEvidence(
        "bypass",
        p,
        { qualityStatus: "VRF", lifecycleStatus: "proven", minStrength: "witnessed" },
        { evidenceType: "E:PRF", strength: "cited" },
      );
      await rawVerification("bypass", claim);

      const run = await reconcile("bypass", p);

      expect(
        run.findings.find(
          (f: any) => f.affectedClaimId === claim && f.law === "ADR-0011:evidence-strength",
        ),
      ).toBeDefined();
    });

    it("C5 · a depends_on CYCLE the write gate cannot be talked into", async () => {
      // enforceClaimRelationshipDag refuses the second edge with `abandon` —
      // there is NO request that produces this state. Raw SQL writes it anyway,
      // which is precisely why a detector for it has to exist.
      const p = await problem("bypass", "c5-dag");
      const a = await rawClaim("bypass", p);
      const b = await rawClaim("bypass", p);
      await rawDependsOn("bypass", p, a, b, null);
      await rawDependsOn("bypass", p, b, a, null);

      const run = await reconcile("bypass", p);

      const cycle = run.findings.find((f: any) => f.law === "C5" && f.rule === "claim-dag-acyclic");
      expect(cycle, "a cycle written around the gate must be caught").toBeDefined();
      expect(cycle.affectedClaimId, "no member of a cycle is more guilty").toBeNull();
    });

    it("C5 · a cycle that exists ONLY through justification sets", async () => {
      const p = await problem("bypass", "c5-sets");
      const a = await rawClaim("bypass", p);
      const b = await rawClaim("bypass", p);
      await rawJustificationSet("bypass", p, a, [b], null);
      await rawJustificationSet("bypass", p, b, [a], null);

      const run = await reconcile("bypass", p);

      expect(
        run.findings.find((f: any) => f.law === "C5" && f.rule === "justification-acyclic"),
      ).toBeDefined();
    });

    it("ADR-0021 · a justification set naming NO acting session", async () => {
      const p = await problem("bypass", "session");
      const holder = await rawClaim("bypass", p);
      const premise = await rawClaim("bypass", p);
      const setId = await rawJustificationSet("bypass", p, holder, [premise], null);

      const run = await reconcile("bypass", p);

      const finding = run.findings.find((f: any) => f.subjectId === setId);
      expect(finding.law).toBe("VISION:methodic-doubt");
      expect(finding.rule).toBe("session-required");
      expect(finding.affectedClaimId, "the claim the broken structure holds up").toBe(holder);
    });

    it("ADR-0021 · a premise the named session never accepted", async () => {
      const p = await problem("bypass", "undisposed");
      const holder = await rawClaim("bypass", p);
      const premise = await rawClaim("bypass", p);
      const sessionId = randomUUID();
      await pool.query(
        `INSERT INTO "frame_sessions" ("id","tenant_id","problem_id","agent_id","formalization_level",
           "started_at","created_at","updated_at","version")
         VALUES ($1,$2,$3,$4,'FL-2',now(),now(),now(),1)`,
        [sessionId, T.bypass.tenant, p, T.bypass.agentId],
      );
      const setId = await rawJustificationSet("bypass", p, holder, [premise], sessionId);

      const run = await reconcile("bypass", p);

      expect(run.findings.find((f: any) => f.subjectId === setId).rule).toBe("use-forces-disposition");
    });

    it("ADR-0014 · a quarantined claim still holding another one up", async () => {
      const p = await problem("bypass", "quarantine");
      const holder = await rawClaim("bypass", p);
      const premise = await rawClaim("bypass", p, { quarantined: true });
      await rawDependsOn("bypass", p, holder, premise, null);

      const run = await reconcile("bypass", p);

      const finding = run.findings.find((f: any) => f.law === "VISION:contradiction");
      expect(finding, "a quarantined premise must be caught").toBeDefined();
      expect(finding.affectedClaimId).toBe(holder);
    });

    it("covers every divergence class the derivation models", () => {
      // Guards against this section silently covering less than it claims. If a
      // law gains a detector, this fails until a bypass is written for it.
      expect([...DETECTED_LAWS].sort()).toEqual(
        [
          "ADR-0011:evidence-lifecycle",
          "ADR-0011:evidence-strength",
          "C2",
          "C5",
          "VISION:contradiction",
          "VISION:methodic-doubt",
        ].sort(),
      );
    });
  });

  // ── 2. the bypass is visible in every instrument ─────────────────────────

  describe("a bypass is visible in all three instruments", () => {
    let problemId: string;
    let claimId: string;

    beforeAll(async () => {
      problemId = await problem("visible", "visible");
      // A VRF claim with real evidence and NO verification record.
      //
      // It used to be a VRF claim with nothing behind it — until A9's backstop
      // made that unwritable. The observability contract needs a bypass that is
      // still POSSIBLE, and this is the cleanest of the three that remain: the
      // trigger admits it (evidence exists) and only the application knows that
      // evidence alone never becomes trusted knowledge.
      claimId = await rawClaimWithEvidence(
        "visible",
        problemId,
        { qualityStatus: "VRF", lifecycleStatus: "proven" },
        { evidenceType: "E:PRF" },
      );
    }, 60_000);

    it("the bypassing row is stamped 'direct', so its provenance is legible", async () => {
      // ADR-0026's trigger. Before reconciliation says anything, the row already
      // admits it did not come through the API.
      const { rows } = await pool.query('SELECT "write_path" FROM "claims" WHERE "id" = $1', [claimId]);
      expect(rows[0].write_path).toBe("direct");
    });

    it("instrument 1 · the finding is persisted, with an age", async () => {
      await reconcile("visible", problemId);

      const found = (
        await get("visible", `/problems/${problemId}/conformance-findings?state=open`)
      ).json();
      const row = found.items.find((f: any) => f.affectedClaimId === claimId);
      expect(row, "the bypass must outlive the response").toBeDefined();
      expect(row.law).toBe("C2");
      expect(row.observedAt).toBeTruthy();
      expect(row.resolvedAt).toBeNull();
    });

    it("instrument 2 · the state view reports it, by law and with an age", async () => {
      const state = (await get("visible", "/system/state")).json();

      expect(state.divergence.openFindings).toBeGreaterThan(0);
      expect(state.divergence.byLaw["C2"]).toBeGreaterThan(0);
      expect(state.divergence.oldestObservedAt).toBeTruthy();
      expect(state.rules.find((r: any) => r.id === "C2").openFindings).toBeGreaterThan(0);
    });

    it("instrument 3 · the counter moved", async () => {
      const { metrics } = await import("../../src/generated/middleware/observability.js");
      expect(
        metrics
          .counter("frame_conformance_findings_total", "")
          .get({ law: "c2_verification", rule: "claim-verification-record", action: "reported" }),
      ).toBeGreaterThan(0);
    });

    it("instrument 4 · enforcing leaves an audit row naming the system and the law", async () => {
      process.env.RECONCILE_ENFORCE_ENABLED = "1";
      try {
        const run = await reconcile("visible", problemId, "enforce");
        expect(run.acted).toBeGreaterThan(0);
      } finally {
        delete process.env.RECONCILE_ENFORCE_ENABLED;
      }

      const { rows } = await pool.query(
        'SELECT * FROM "claim_audit_log" WHERE "claim_id" = $1 AND "system_actor" = $2',
        [claimId, "reconcile"],
      );
      expect(rows.length, "an enforced action must leave a trail").toBeGreaterThan(0);
      expect(rows[0].previous_quality_status).toBe("VRF");
      expect(rows[0].new_quality_status).toBe("OPN");
      expect(rows[0].law).toBe("C2");
      expect(rows[0].changed_by_agent_id, "the system has no author").toBeNull();
    });

    it("and the demotion is OPN, never RFT — unsupported is not false", async () => {
      const { rows } = await pool.query('SELECT "quality_status" FROM "claims" WHERE "id" = $1', [
        claimId,
      ]);
      expect(rows[0].quality_status).toBe("OPN");
    });

    it("a second enforcing run finds nothing left to do, and CLOSES the finding", async () => {
      process.env.RECONCILE_ENFORCE_ENABLED = "1";
      try {
        const run = await reconcile("visible", problemId, "enforce");
        expect(run.acted, "acting twice on one divergence is a bug").toBe(0);
      } finally {
        delete process.env.RECONCILE_ENFORCE_ENABLED;
      }

      const found = (
        await get("visible", `/problems/${problemId}/conformance-findings?state=all`)
      ).json();
      const row = found.items.find((f: any) => f.affectedClaimId === claimId);
      expect(row.resolvedAt, "a repaired divergence is closed, not deleted").toBeTruthy();
    });
  });

  // ── 3. the negative ──────────────────────────────────────────────────────

  describe("the negative: a legally-built problem is silent", () => {
    // Half the value of the suite. A detector that alarms on everything tells
    // you nothing, and would make every assertion above meaningless.
    let problemId: string;

    beforeAll(async () => {
      const res = await post("clean", "/problems", {
        title: "a lawful problem",
        domain: "adv",
        target: "t",
      });
      expect(res.statusCode, res.body).toBe(201);
      problemId = res.json().id;
      const agentId = T.clean.agentId;

      const claim = async (statement: string) => {
        const r = await post("clean", "/claims", {
          problemId,
          agentId,
          statement,
          domainContext: "adv",
          kind: "empirical",
          falsifier: "a concrete counterexample would refute this",
        });
        expect(r.statusCode, r.body).toBe(201);
        return r.json();
      };

      // A fully lawful ledger, built entirely through the API.
      const proved = await claim("a claim that is properly proved");
      const premise = await claim("a premise that was properly disposed");
      expect(
        (
          await post("clean", "/evidence", {
            problemId,
            claimId: proved.id,
            evidenceType: "E:PRF",
            kind: "derivation",
            strength: "checked",
            supports: true,
            addedByAgentId: agentId,
            addedAt: new Date().toISOString(),
            note: "a proof",
          })
        ).statusCode,
      ).toBe(201);
      expect(
        (
          await post("clean", "/verifications", {
            claimId: proved.id,
            verifiedByAgentId: agentId,
            verifiedAt: new Date().toISOString(),
            verificationMethod: "recheck",
            result: true,
            confidenceFromVerification: "high",
          })
        ).statusCode,
      ).toBe(201);
      const promoted = await app.inject({
        method: "PATCH",
        url: `/claims/${proved.id}`,
        headers: T.clean.headers,
        payload: { qualityStatus: "VRF", changedByAgentId: agentId },
      });
      expect(promoted.statusCode, promoted.body).toBe(200);

      const session = (
        await post("clean", "/frame-sessions", {
          problemId,
          agentId,
          formalizationLevel: "FL-2",
          startedAt: "2026-01-01T00:00:00.000Z",
        })
      ).json();
      expect(
        (
          await post("clean", "/session-assessments", {
            frameSessionId: session.id,
            claimId: premise.id,
            disposition: "accepted",
          })
        ).statusCode,
      ).toBe(201);
      const set = await post("clean", "/justification-sets", {
        problemId,
        claimId: proved.id,
        members: [premise.id],
        frameSessionId: session.id,
      });
      expect(set.statusCode, set.body).toBe(201);
    }, 60_000);

    it("reports ZERO findings", async () => {
      const run = await reconcile("clean", problemId);
      expect(run.findings, "a lawful ledger must be silent").toEqual([]);
      expect(run.divergent).toBe(0);
    });

    it("and the state view agrees — no open findings for this tenant", async () => {
      const state = (await get("clean", "/system/state")).json();
      expect(state.divergence.openFindings).toBe(0);
      expect(state.divergence.byLaw).toEqual({});
    });

    it("but still reports the laws it CANNOT check — silence is not coverage", async () => {
      // The clean case is exactly where "no findings" is most likely to be
      // misread as "fully verified". Nine laws have no detector, and the state
      // view says so in the same breath as the zero.
      const state = (await get("clean", "/system/state")).json();
      expect(state.divergence.uncheckedLaws.length).toBeGreaterThan(0);
      expect(state.coverage.withDetector).toBe(DETECTED_LAWS.length);
      expect(state.coverage.fullBackstops).toBe(0);
    });

    it("every claim in it came through the API", async () => {
      const { rows } = await pool.query(
        'SELECT DISTINCT "write_path" FROM "claims" WHERE "problem_id" = $1',
        [problemId],
      );
      expect(rows.map((r) => r.write_path)).toEqual(["api"]);
    });
  });
});
