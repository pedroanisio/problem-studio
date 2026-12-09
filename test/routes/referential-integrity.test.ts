import { describe, expect, it } from "vitest";
import { createPgMemHarness, getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function researcherJwt() {
  const { signTestJwt } = await getRouteHarness();
  return signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher"], sub: "ref-test" });
}

describe("referential integrity gate", () => {
  it("rejects a dangling STRICT reference with the canonical ER:REF envelope", async () => {
    const { app } = await getRouteHarness();
    const jwt = await researcherJwt();

    const res = await app.inject({
      method: "POST",
      url: "/evidence",
      headers: auth(jwt),
      payload: {
        problemId: "test-id",
        claimId: "missing-claim",
        supports: true,
        kind: "citation",
        addedByAgentId: "test-id",
        addedAt: new Date("2026-01-01T00:00:00.000Z").toISOString(),
        note: "generated evidence note",
      },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "reference_not_found",
      code: "ER:REF",
      retryable: false,
      law: "reference-policy:STRICT",
      violations: [{ path: "/claimId", value: "missing-claim", expected: "claims", policy: "STRICT" }],
      remediation: { action: "create_referent", resource: "claims", businessKey: "missing-claim", then: "retry" },
    });
  });

  it("rejects a command write with a dangling command reference as ER:REF", async () => {
    const { app } = await getRouteHarness();
    const jwt = await researcherJwt();

    const res = await app.inject({
      method: "POST",
      url: "/studios/missing-studio/sessions",
      headers: auth(jwt),
      payload: {
        studioId: "missing-studio",
        sessionFile: "sessions/missing.md",
      },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "reference_not_found",
      code: "ER:REF",
      violations: [{ path: "/studioId", value: "missing-studio", expected: "studios", policy: "STRICT" }],
      remediation: { action: "create_referent", resource: "studios", businessKey: "missing-studio", then: "retry" },
    });
  });

  it.each([
    [
      "CreateStudio",
      "/studios",
      { problemId: "missing-problem", name: "S", goal: "g" },
    ],
    [
      "AskQuestion",
      "/questions",
      { problemId: "missing-problem", question: "Q?", priority: "high" },
    ],
    [
      "CreateSource",
      "/sources",
      {
        problemId: "missing-problem",
        kind: "peer_reviewed_paper",
        citation: "Missing Problem Source",
        reliability: "authoritative",
      },
    ],
  ])("rejects %s with a dangling problemId as ER:REF", async (_name, url, payload) => {
    const { app } = await getRouteHarness();
    const jwt = await researcherJwt();

    const res = await app.inject({
      method: "POST",
      url,
      headers: auth(jwt),
      payload,
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "reference_not_found",
      code: "ER:REF",
      violations: [{ path: "/problemId", value: "missing-problem", expected: "problems", policy: "STRICT" }],
      remediation: { action: "create_referent", resource: "problems", businessKey: "missing-problem", then: "retry" },
    });
  });

  it("rejects dangling STRICT array reference elements as ER:REF", async () => {
    const { app } = await getRouteHarness();
    const jwt = await researcherJwt();

    const res = await app.inject({
      method: "POST",
      url: "/facts",
      headers: auth(jwt),
      payload: {
        problemId: "test-id",
        statement: "A derived fact cannot cite a missing source fact.",
        domainContext: "referential-integrity",
        kind: "derived",
        derivedFromFactIds: ["missing-source-fact"],
      },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "reference_not_found",
      code: "ER:REF",
      violations: [
        { path: "/derivedFromFactIds", value: "missing-source-fact", expected: "facts", policy: "STRICT" },
      ],
      remediation: { action: "create_referent", resource: "facts", businessKey: "missing-source-fact", then: "retry" },
    });
  });

  it("records dangling ADVISORY references as structured outbox signals without rejecting the write", async () => {
    const { app, pool } = await getRouteHarness();
    const jwt = await researcherJwt();

    const res = await app.inject({
      method: "POST",
      url: "/evidence",
      headers: auth(jwt),
      payload: {
        problemId: "test-id",
        claimId: "claim-x",
        workId: "future-work",
        supports: true,
        kind: "citation",
        evidenceType: "E:REF",
        addedByAgentId: "agent-1",
        addedAt: new Date("2026-01-01T00:00:00.000Z").toISOString(),
        note: "advisory citation planned before the work row exists",
      },
    });

    expect(res.statusCode, res.body).toBe(201);
    const events = await pool.query(
      `SELECT event_name, payload FROM "events_outbox" WHERE event_name = 'DanglingAdvisoryReference' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(events.rows[0]).toMatchObject({
      event_name: "DanglingAdvisoryReference",
      payload: {
        entity: "Evidence",
        references: [{ field: "workId", value: "future-work", target: "works", policy: "ADVISORY" }],
      },
    });
  });

  it("maps DB foreign-key violations to the same ER:REF business error", async () => {
    await getRouteHarness();
    const { toReferenceNotFoundError } = await import("../../src/application/crud/factory.js");
    const { DomainError } = await import("../../src/generated/errors.js");
    const mapped = toReferenceNotFoundError({
      code: "23503",
      constraint: "proposed_trials_direction_fk",
      detail: "Key (problem_id, direction_id)=(p-ri, missing-direction) is not present in table \"directions\".",
    });

    expect(mapped).toBeInstanceOf(DomainError);
    expect(mapped).toMatchObject({
      errorClass: "reference_not_found",
      code: "ER:REF",
      status: 422,
    });

    expect(toReferenceNotFoundError({ code: "23505" })).toBeNull();
    expect(toReferenceNotFoundError(null)).toBeNull();

    expect(
      toReferenceNotFoundError({
        code: "23503",
        constraint: "claims_agent_id_fkey",
        detail: "Key (agent_id)=(missing-agent) is not present in table \"agents\".",
      }),
    ).toMatchObject({
      errorClass: "reference_not_found",
      extra: {
        violations: [{ path: "/agentId", value: "missing-agent", expected: "claims_agent_id_fkey" }],
      },
    });

    expect(
      toReferenceNotFoundError({
        code: "23503",
        constraint: "",
      }),
    ).toMatchObject({
      errorClass: "reference_not_found",
      extra: {
        violations: [{ path: "/reference", value: "unknown", expected: "referenced resource" }],
      },
    });

    expect(
      toReferenceNotFoundError({
        code: "23503",
        constraint: "proposed_trials_direction_fk",
      }),
    ).toMatchObject({
      errorClass: "reference_not_found",
      extra: {
        violations: [{ path: "/directionId", value: "unknown", expected: "directions" }],
      },
    });

    expect(
      toReferenceNotFoundError({
        code: "23503",
        constraint: "custom_owner_fkey",
        detail: "Key (owner)=(missing-owner) is not present in table \"owners\".",
      }),
    ).toMatchObject({
      errorClass: "reference_not_found",
      extra: {
        violations: [{ path: "/owner", value: "missing-owner", expected: "custom_owner_fkey" }],
      },
    });
  });

  // drizzle-orm (≥0.44) never lets a driver error through bare: it wraps it in a
  // DrizzleQueryError and keeps the pg error on `cause`. The cases above pass
  // bare objects, which is why a translator reading only `error.code` passed
  // here while every real FK violation and serialization failure was a 500.
  it("translates driver errors through drizzle's DrizzleQueryError wrapper", async () => {
    await getRouteHarness();
    const { DrizzleQueryError } = await import("drizzle-orm");
    const { toReferenceNotFoundError, translatePersistenceError } = await import(
      "../../src/application/crud/factory.js"
    );
    const wrap = (cause: Record<string, unknown>) =>
      new DrizzleQueryError('update "frame_sessions" set "resumption_id" = $1', ["missing-resumption"], cause as never);

    expect(
      toReferenceNotFoundError(
        wrap({
          code: "23503",
          constraint: "frame_sessions_resumption_id_resumptions_id_fk",
          detail: 'Key (resumption_id)=(missing-resumption) is not present in table "resumptions".',
        }),
      ),
    ).toMatchObject({
      errorClass: "reference_not_found",
      code: "ER:REF",
      status: 422,
      extra: { violations: [{ path: "/resumptionId", value: "missing-resumption" }] },
    });

    for (const code of ["40001", "40P01"]) {
      expect(translatePersistenceError(wrap({ code }))).toMatchObject({
        errorClass: "version_conflict",
        retryable: true,
      });
    }

    // Anything else is not ours to reinterpret: the original error comes back.
    const unique = wrap({ code: "23505" });
    expect(translatePersistenceError(unique)).toBe(unique);
  });

  it("models the Direction composite FK in the pg-mem referential harness", async () => {
    const { pool } = createPgMemHarness({ modelForeignKeys: true, seed: false });
    const now = new Date("2026-01-01T00:00:00.000Z").toISOString();

    await pool.query(
      `INSERT INTO "problems" ("id","title","domain","target","problem_verdict","verdict_confidence","created_at","updated_at","version")
       VALUES ('p-ri','P','d','t','V:UNA',0,$1,$1,1)`,
      [now],
    );

    await expect(
      pool.query(
        `INSERT INTO "proposed_trials"
         ("id","problem_id","direction_id","label","strategy_type","basis","novelty","operator","target_clauses","planned_steps","expected_leverage","risk","frontier","created_at","updated_at","version")
         VALUES ('pt-ri','p-ri','missing-direction','L','search','basis','NOV:NEW','operator',ARRAY[]::text[],ARRAY['step']::text[],'high','low','FR:OPN',$1,$1,1)`,
        [now],
      ),
    ).rejects.toThrow(/foreign key constraint/);

    await pool.query(
      `INSERT INTO "agents" ("id","type","name","status","created_at","updated_at","version")
       VALUES ('agent-ri','human','Referential Agent','active',$1,$1,1)`,
      [now],
    );

    await expect(
      pool.query(
        `INSERT INTO "trials"
         ("id","problem_id","agent_id","timestamp","targets","discharges","strategy","execution","outcome","insights","created_at","updated_at","version")
         VALUES ('trial-ri','p-ri','agent-ri',$1,ARRAY[]::text[],'missing-direction','{}'::jsonb,'{}'::jsonb,'inconclusive','[]'::jsonb,$1,$1,1)`,
        [now],
      ),
    ).rejects.toThrow(/foreign key constraint/);
  });
});
