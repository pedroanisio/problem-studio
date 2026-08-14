// Behavioral coverage for the FRAME Phase 2 reasoning routes — exercised through
// the real app + persistence (pg-mem). Kept separate from reasoning.routes.test.ts
// ON PURPOSE: importing the route module statically loads auth.ts and snapshots
// JWKS_URI before the harness can set it (auth would fall back to the local HMAC
// path and 500). This file imports ONLY the harness, which sets the auth env
// before it dynamically loads buildApp.
import { randomUUID } from "node:crypto";

import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { metrics } from "../../src/generated/middleware/observability.js";

beforeEach(() => {
  __resetRateLimit();
  metrics.__reset();
});
afterEach(() => vi.unstubAllGlobals());
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, pool, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });
  const newProblem = async () => (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
  const claim = async (problemId: string, overrides: Record<string, unknown> = {}) =>
    (
      await post("/claims", {
        problemId,
        agentId: "agent-1",
        statement: "Mercury is a planet.",
        domainContext: "astronomy",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
        confidenceLevel: "high",
        ...overrides,
      })
    ).json();
  const fact = async (problemId: string, overrides: Record<string, unknown> = {}) =>
    (
      await post("/facts", {
        problemId,
        statement: "Mercury is a planet.",
        domainContext: "astronomy",
        kind: "given",
        ...overrides,
      })
    ).json();
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers: auth(jwt), payload });
  return { post, patch, get, newProblem, claim, fact, pool };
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
    expect(
      metrics
        .counter("reasoning_extract_requests_total", "")
        .get({ problem_id: p.id, source_table: "raw_text", method: "deterministic_pattern_v1" }),
    ).toBe(1);
    expect(
      metrics
        .counter("reasoning_extract_candidates_total", "")
        .get({ problem_id: p.id, source_table: "raw_text", method: "deterministic_pattern_v1" }),
    ).toBe(res.json().count);
  });

  it("extract is idempotent for the same pending canonical triple", async () => {
    const { post, newProblem, claim } = await ctx();
    const p = await newProblem();
    const c = await claim(p.id);
    const payload = { statement: "Mercury is a planet.", sourceTable: "claims", sourceId: c.id };

    const first = await post(`/problems/${p.id}/reasoning/extract`, payload);
    const second = await post(`/problems/${p.id}/reasoning/extract`, payload);

    expect(first.statusCode, first.body).toBe(201);
    expect(second.statusCode, second.body).toBe(201);
    expect(first.json().count).toBe(1);
    expect(second.json().count).toBe(1);
    expect(second.json().items[0].id).toBe(first.json().items[0].id);
    expect(second.json().items[0].status).toBe("pending");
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
    expect(
      metrics
        .counter("reasoning_review_decisions_total", "")
        .get({
          artifact_type: "canonical_triple_candidate",
          reviewer_id: "agent-1",
          outcome: "accepted",
          confidence_band: "0.5-0.8",
        }),
    ).toBe(1);
    expect(
      metrics
        .counter("reasoning_materializations_total", "")
        .get({ artifact_type: "canonical_triple_candidate", target_table: "claims", outcome: "success" }),
    ).toBe(1);
  });

  it("accepting a claim-scoped candidate records the prior authoritative triple in claim history", async () => {
    const { post, get, newProblem, claim } = await ctx();
    const p = await newProblem();
    const c = await claim(p.id, {
      subject: "Hermes",
      predicate: "same_as",
      object: "messenger",
    });
    const ext = await post(`/problems/${p.id}/reasoning/extract`, {
      statement: "Mercury is a planet.",
      sourceTable: "claims",
      sourceId: c.id,
    });
    const candidateId = ext.json().items[0].id;

    const resolved = await post(`/canonical-triple-candidates/${candidateId}/resolve`, {
      outcome: "accepted",
      reviewedByAgentId: "agent-1",
      note: "materialize canonical triple",
    });
    expect(resolved.statusCode, resolved.body).toBe(200);

    const auditRows = (await get("/claim-audit-log?limit=200")).json().items.filter((row: { claimId: string }) => row.claimId === c.id);
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toMatchObject({
      claimId: c.id,
      previousState: "asserted",
      newState: "asserted",
      changedByAgentId: "agent-1",
      reason: "phase2 canonical triple materialization",
    });
    expect(auditRows[0].metadata).toMatchObject({
      canonicalTripleCandidateId: candidateId,
      previousTriple: { subject: "Hermes", predicate: "same_as", object: "messenger" },
      newTriple: { subject: "Mercury", predicate: "is_a", object: "planet" },
    });
  });

  it("concurrent accepts against the same claim cannot both materialize", async () => {
    const { post, get, newProblem, claim } = await ctx();
    const p = await newProblem();
    const c = await claim(p.id);
    const first = await post(`/problems/${p.id}/reasoning/extract`, {
      statement: "Mercury is a planet.",
      sourceTable: "claims",
      sourceId: c.id,
    });
    const second = await post(`/problems/${p.id}/reasoning/extract`, {
      statement: "Mercury explains perihelion.",
      sourceTable: "claims",
      sourceId: c.id,
    });

    const [a, b] = await Promise.all([
      post(`/canonical-triple-candidates/${first.json().items[0].id}/resolve`, {
        outcome: "accepted",
        reviewedByAgentId: "agent-1",
      }),
      post(`/canonical-triple-candidates/${second.json().items[0].id}/resolve`, {
        outcome: "accepted",
        reviewedByAgentId: "agent-1",
      }),
    ]);

    const statuses = [a.statusCode, b.statusCode].sort();
    expect(statuses).toEqual([200, 409]);
    const conflict = [a, b].find((res) => res.statusCode === 409);
    expect(conflict?.json().title).toBe("version_conflict");
    const auditRows = (await get("/claim-audit-log?limit=200")).json().items.filter((row: { claimId: string }) => row.claimId === c.id);
    expect(auditRows).toHaveLength(1);
  });

  it("accepting a stale fact-scoped candidate returns version_conflict and leaves it pending", async () => {
    const { post, patch, get, newProblem, fact } = await ctx();
    const p = await newProblem();
    const f = await fact(p.id);
    const ext = await post(`/problems/${p.id}/reasoning/extract`, {
      statement: "Mercury is a planet.",
      sourceTable: "facts",
      sourceId: f.id,
    });
    const candidateId = ext.json().items[0].id;

    const changed = await patch(`/facts/${f.id}`, { statement: "Mercury remains a planet." });
    expect(changed.statusCode, changed.body).toBe(200);

    const resolved = await post(`/canonical-triple-candidates/${candidateId}/resolve`, {
      outcome: "accepted",
      reviewedByAgentId: "agent-1",
    });
    expect(resolved.statusCode, resolved.body).toBe(409);
    expect(resolved.json().title).toBe("version_conflict");
    expect(
      metrics
        .counter("reasoning_materializations_total", "")
        .get({ artifact_type: "canonical_triple_candidate", target_table: "facts", outcome: "failure" }),
    ).toBe(1);

    const candidates = (await get("/canonical-triple-candidates?limit=200")).json().items;
    expect(candidates.find((row: { id: string }) => row.id === candidateId).status).toBe("pending");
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
    expect((await get(`/claims/${c.id}`)).json().subject).toBeUndefined(); // untouched (unset ⇒ absent, F1)

    const again = await post(`/canonical-triple-candidates/${candidateId}/resolve`, { outcome: "accepted", reviewedByAgentId: "agent-1" });
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().title).toBe("invalid_state_transition");
  });

  it("candidate resolve validates the body (422) and unknown id (404)", async () => {
    const { post } = await ctx();
    expect((await post("/canonical-triple-candidates/none/resolve", { outcome: "accepted" })).statusCode).toBe(422); // no actor
    expect((await post("/canonical-triple-candidates/none/resolve", { outcome: "accepted", reviewedByAgentId: "a1" })).statusCode).toBe(404);
  });

  it("records external extractor failures and labels explicit fallback output", async () => {
    const previousUrl = process.env.CANONICAL_EXTRACTOR_URL;
    process.env.CANONICAL_EXTRACTOR_URL = "http://extractor.local";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503, text: async () => "offline" }) as Response),
    );
    try {
      const { post, newProblem, pool } = await ctx();
      const p = await newProblem();

      const failed = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Mercury is a planet." });
      expect(failed.statusCode, failed.body).toBe(502);
      expect(failed.json().title).toBe("external_service_failed");

      const fallback = await post(`/problems/${p.id}/reasoning/extract`, {
        statement: "Mercury is a planet.",
        allowDeterministicFallback: true,
      });
      expect(fallback.statusCode, fallback.body).toBe(201);
      expect(fallback.json().items[0].extractionMethod).toBe("external_canonical_extractor_fallback_deterministic_pattern_v1");

      const outbox = await pool.query(
        `SELECT event_name, payload FROM "events_outbox" WHERE event_name = 'ReasoningExternalAttemptFailed' ORDER BY created_at ASC`,
      );
      expect(outbox.rows).toHaveLength(2);
      expect(outbox.rows.map((r: { payload: any }) => r.payload)).toEqual([
        expect.objectContaining({ service: "canonical_extractor", fallbackUsed: false, problemId: p.id }),
        expect.objectContaining({ service: "canonical_extractor", fallbackUsed: true, problemId: p.id }),
      ]);
    } finally {
      if (previousUrl === undefined) delete process.env.CANONICAL_EXTRACTOR_URL;
      else process.env.CANONICAL_EXTRACTOR_URL = previousUrl;
    }
  });

  it("meters successful external extractor usage as tenant cost", async () => {
    const previousUrl = process.env.CANONICAL_EXTRACTOR_URL;
    process.env.CANONICAL_EXTRACTOR_URL = "http://extractor.local";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          candidates: [
            {
              subject: "Mercury",
              predicate: "is_a",
              object: "planet",
              confidence: 0.91,
              rationale: "explicit statement",
              sourceSpan: "Mercury is a planet.",
            },
          ],
        }),
      }) as Response),
    );
    try {
      const { post, newProblem, pool } = await ctx();
      const p = await newProblem();

      const res = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Mercury is a planet." });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().items[0].extractionMethod).toBe("external_canonical_extractor");

      const outbox = await pool.query(
        `SELECT event_name, payload, tenant_id FROM "events_outbox"
         WHERE event_name = 'ReasoningExternalUsageRecorded'
         ORDER BY created_at DESC LIMIT 1`,
      );
      expect(outbox.rows).toHaveLength(1);
      expect(outbox.rows[0].tenant_id).toBe("test-tenant_id");
      expect(outbox.rows[0].payload).toMatchObject({
        problemId: p.id,
        service: "canonical_extractor",
        operation: "ExtractCanonicalTriples",
        status: "success",
        fallbackUsed: false,
        estimatedCostCents: 1,
      });
    } finally {
      if (previousUrl === undefined) delete process.env.CANONICAL_EXTRACTOR_URL;
      else process.env.CANONICAL_EXTRACTOR_URL = previousUrl;
    }
  });

  it("routes external extraction through the tenant model config and secret reference", async () => {
    const previousGlobalUrl = process.env.CANONICAL_EXTRACTOR_URL;
    const previousSecret = process.env.TENANT_TEST_EXTRACTOR_KEY;
    process.env.CANONICAL_EXTRACTOR_URL = "http://global-extractor.local";
    process.env.TENANT_TEST_EXTRACTOR_KEY = "tenant-secret-token";
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            subject: "Venus",
            predicate: "is_a",
            object: "planet",
            confidence: 0.91,
            rationale: "tenant extractor",
            sourceSpan: "Venus is a planet.",
          },
        ],
      }),
    }) as Response);
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const { post, newProblem, pool } = await ctx();
      await pool.query(`DELETE FROM "tenant_model_configs" WHERE tenant_id = $1 AND service = $2`, ["test-tenant_id", "canonical_extractor"]);
      await pool.query(
        `INSERT INTO "tenant_model_configs"
         ("id","tenant_id","service","endpoint_url","api_key_env_var","auth_header_name","enabled","created_at","updated_at")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          "test-tenant_id",
          "canonical_extractor",
          "http://tenant-extractor.local",
          "TENANT_TEST_EXTRACTOR_KEY",
          "x-api-key",
          true,
          new Date(),
          new Date(),
        ],
      );
      const p = await newProblem();

      const res = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Venus is a planet." });
      expect(res.statusCode, res.body).toBe(201);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe("http://tenant-extractor.local");
      expect(fetchSpy.mock.calls[0][1]).toMatchObject({
        headers: expect.objectContaining({
          "content-type": "application/json",
          "x-api-key": "tenant-secret-token",
        }),
      });
      expect(fetchSpy.mock.calls[0][0]).not.toBe("http://global-extractor.local");
    } finally {
      if (previousGlobalUrl === undefined) delete process.env.CANONICAL_EXTRACTOR_URL;
      else process.env.CANONICAL_EXTRACTOR_URL = previousGlobalUrl;
      if (previousSecret === undefined) delete process.env.TENANT_TEST_EXTRACTOR_KEY;
      else process.env.TENANT_TEST_EXTRACTOR_KEY = previousSecret;
    }
  });

  it("omits tenant extractor auth when the configured secret reference is not set", async () => {
    const previousGlobalUrl = process.env.CANONICAL_EXTRACTOR_URL;
    const previousSecret = process.env.TENANT_MISSING_EXTRACTOR_KEY;
    process.env.CANONICAL_EXTRACTOR_URL = "http://global-extractor.local";
    delete process.env.TENANT_MISSING_EXTRACTOR_KEY;
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ candidates: [] }),
    }) as Response);
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const { post, newProblem, pool } = await ctx();
      await pool.query(`DELETE FROM "tenant_model_configs" WHERE tenant_id = $1 AND service = $2`, ["test-tenant_id", "canonical_extractor"]);
      await pool.query(
        `INSERT INTO "tenant_model_configs"
         ("id","tenant_id","service","endpoint_url","api_key_env_var","auth_header_name","enabled","created_at","updated_at")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          "test-tenant_id",
          "canonical_extractor",
          "http://tenant-extractor-no-secret.local",
          "TENANT_MISSING_EXTRACTOR_KEY",
          "x-api-key",
          true,
          new Date(),
          new Date(),
        ],
      );
      const p = await newProblem();

      const res = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Venus is a planet." });
      expect(res.statusCode, res.body).toBe(201);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe("http://tenant-extractor-no-secret.local");
      expect(fetchSpy.mock.calls[0][1]).toMatchObject({
        headers: expect.not.objectContaining({ "x-api-key": expect.any(String) }),
      });
    } finally {
      if (previousGlobalUrl === undefined) delete process.env.CANONICAL_EXTRACTOR_URL;
      else process.env.CANONICAL_EXTRACTOR_URL = previousGlobalUrl;
      if (previousSecret === undefined) delete process.env.TENANT_MISSING_EXTRACTOR_KEY;
      else process.env.TENANT_MISSING_EXTRACTOR_KEY = previousSecret;
    }
  });

  it("falls back to the global extractor hook when the tenant config is disabled", async () => {
    const previousGlobalUrl = process.env.CANONICAL_EXTRACTOR_URL;
    process.env.CANONICAL_EXTRACTOR_URL = "http://global-extractor.local";
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({ candidates: [] }),
    }) as Response);
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const { post, newProblem, pool } = await ctx();
      await pool.query(`DELETE FROM "tenant_model_configs" WHERE tenant_id = $1 AND service = $2`, ["test-tenant_id", "canonical_extractor"]);
      await pool.query(
        `INSERT INTO "tenant_model_configs"
         ("id","tenant_id","service","endpoint_url","api_key_env_var","auth_header_name","enabled","created_at","updated_at")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          "test-tenant_id",
          "canonical_extractor",
          "http://disabled-tenant-extractor.local",
          null,
          "authorization",
          false,
          new Date(),
          new Date(),
        ],
      );
      const p = await newProblem();

      const res = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Venus is a planet." });
      expect(res.statusCode, res.body).toBe(201);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe("http://global-extractor.local");
      expect(fetchSpy.mock.calls[0][0]).not.toBe("http://disabled-tenant-extractor.local");
    } finally {
      if (previousGlobalUrl === undefined) delete process.env.CANONICAL_EXTRACTOR_URL;
      else process.env.CANONICAL_EXTRACTOR_URL = previousGlobalUrl;
    }
  });

  it("blocks external extractor calls when tenant monthly spend is exhausted", async () => {
    const previousUrl = process.env.CANONICAL_EXTRACTOR_URL;
    const previousLimit = process.env.TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS;
    process.env.CANONICAL_EXTRACTOR_URL = "http://extractor.local";
    process.env.TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS = "1";
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => ({ candidates: [] }) }) as Response);
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const { post, newProblem, pool } = await ctx();
      const p = await newProblem();
      await pool.query(
        `INSERT INTO "events_outbox"
         ("id","event_name","payload","tenant_id","status","attempts","max_attempts","created_at")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          randomUUID(),
          "ReasoningExternalUsageRecorded",
          { service: "canonical_extractor", estimatedCostCents: 1, spendPeriod: new Date().toISOString().slice(0, 7) },
          "test-tenant_id",
          "pending",
          0,
          5,
          new Date(),
        ],
      );

      const res = await post(`/problems/${p.id}/reasoning/extract`, { statement: "Mercury is a planet." });
      expect(res.statusCode, res.body).toBe(429);
      expect(res.json().title).toBe("rate_limited");
      expect(res.json().detail).toContain("external reasoning spend limit");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      if (previousUrl === undefined) delete process.env.CANONICAL_EXTRACTOR_URL;
      else process.env.CANONICAL_EXTRACTOR_URL = previousUrl;
      if (previousLimit === undefined) delete process.env.TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS;
      else process.env.TENANT_EXTERNAL_REASONING_MONTHLY_SPEND_LIMIT_CENTS = previousLimit;
    }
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
    expect(
      metrics.counter("reasoning_infer_requests_total", "").get({ problem_id: p.id, reasoner: "local_owl_fragment_v1" }),
    ).toBe(1);
    expect(metrics.counter("reasoning_infer_axioms_total", "").get({ problem_id: p.id, reasoner: "local_owl_fragment_v1" })).toBe(2);
    expect(metrics.counter("reasoning_infer_inferences_total", "").get({ problem_id: p.id, reasoner: "local_owl_fragment_v1" })).toBe(
      inf.json().count,
    );
  });

  it("reports duplicate inference suppression", async () => {
    const { post, newProblem } = await ctx();
    const p = await newProblem();
    await axiom(post, p.id, "Mercury", "Planet");
    await axiom(post, p.id, "Planet", "Body");

    const first = await post(`/problems/${p.id}/reasoning/infer`);
    const second = await post(`/problems/${p.id}/reasoning/infer`);

    expect(first.statusCode, first.body).toBe(201);
    expect(second.statusCode, second.body).toBe(201);
    expect(first.json().count).toBeGreaterThan(0);
    expect(second.json().count).toBe(0);
    expect(
      metrics
        .counter("reasoning_duplicate_inferences_suppressed_total", "")
        .get({ problem_id: p.id, reasoner: "local_owl_fragment_v1" }),
    ).toBe(first.json().count);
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
    expect(
      metrics
        .counter("reasoning_review_decisions_total", "")
        .get({
          artifact_type: "reasoning_inference",
          reviewer_id: "agent-1",
          outcome: "accepted",
          confidence_band: "0.8-1.0",
        }),
    ).toBe(1);
    expect(
      metrics
        .counter("reasoning_materializations_total", "")
        .get({ artifact_type: "reasoning_inference", target_table: "ontology_axioms", outcome: "success" }),
    ).toBe(1);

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
    expect(rej.json().propagatedToTable).toBeUndefined(); // unset ⇒ absent (F1)
    expect((await get("/ontology-axioms?limit=200")).json().items.length).toBe(before); // unchanged
  });

  it("inference resolve handles unknown id (404)", async () => {
    const { post } = await ctx();
    expect((await post("/reasoning-inferences/none/resolve", { outcome: "rejected", reviewedByAgentId: "a1" })).statusCode).toBe(404);
  });

  it("routes external inference through the tenant model config and bearer secret reference", async () => {
    const previousGlobalUrl = process.env.OWL_REASONER_URL;
    const previousSecret = process.env.TENANT_TEST_REASONER_KEY;
    process.env.OWL_REASONER_URL = "http://global-reasoner.local";
    process.env.TENANT_TEST_REASONER_KEY = "tenant-reasoner-token";
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        inferences: [
          {
            inferenceType: "entity_subsumption",
            subject: "Venus",
            predicate: "subclass_of",
            object: "Body",
            confidence: 0.88,
            explanation: "tenant reasoner",
            supportingAxiomIds: ["tenant-a1"],
          },
        ],
      }),
    }) as Response);
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const { post, newProblem, pool } = await ctx();
      await pool.query(
        `INSERT INTO "tenant_model_configs"
         ("id","tenant_id","service","endpoint_url","api_key_env_var","auth_header_name","enabled","created_at","updated_at")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          "test-tenant_id",
          "owl_reasoner",
          "http://tenant-reasoner.local",
          "TENANT_TEST_REASONER_KEY",
          "authorization",
          true,
          new Date(),
          new Date(),
        ],
      );
      const p = await newProblem();

      const res = await post(`/problems/${p.id}/reasoning/infer`);
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json()).toMatchObject({
        reasoner: "external_owl_reasoner",
        count: 1,
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy.mock.calls[0][0]).toBe("http://tenant-reasoner.local");
      expect(fetchSpy.mock.calls[0][1]).toMatchObject({
        headers: expect.objectContaining({
          "content-type": "application/json",
          authorization: "Bearer tenant-reasoner-token",
        }),
      });
      expect(fetchSpy.mock.calls[0][0]).not.toBe("http://global-reasoner.local");
    } finally {
      if (previousGlobalUrl === undefined) delete process.env.OWL_REASONER_URL;
      else process.env.OWL_REASONER_URL = previousGlobalUrl;
      if (previousSecret === undefined) delete process.env.TENANT_TEST_REASONER_KEY;
      else process.env.TENANT_TEST_REASONER_KEY = previousSecret;
    }
  });

  it("records external reasoner failures and labels explicit local fallback output", async () => {
    const previousUrl = process.env.OWL_REASONER_URL;
    process.env.OWL_REASONER_URL = "http://reasoner.local";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503, text: async () => "offline" }) as Response),
    );
    try {
      const { post, newProblem, pool } = await ctx();
      const p = await newProblem();

      const failed = await post(`/problems/${p.id}/reasoning/infer`);
      expect(failed.statusCode, failed.body).toBe(502);
      expect(failed.json().title).toBe("external_service_failed");

      const fallback = await post(`/problems/${p.id}/reasoning/infer`, { allowLocalFallback: true });
      expect(fallback.statusCode, fallback.body).toBe(201);
      expect(fallback.json()).toMatchObject({
        reasoner: "external_owl_reasoner_fallback_local_owl_fragment_v1",
        count: 0,
      });

      const outbox = await pool.query(
        `SELECT event_name, payload FROM "events_outbox" WHERE event_name = 'ReasoningExternalAttemptFailed' ORDER BY created_at ASC`,
      );
      expect(outbox.rows.map((r: { payload: any }) => r.payload)).toContainEqual(
        expect.objectContaining({ service: "owl_reasoner", fallbackUsed: false, problemId: p.id }),
      );
      expect(outbox.rows.map((r: { payload: any }) => r.payload)).toContainEqual(
        expect.objectContaining({ service: "owl_reasoner", fallbackUsed: true, problemId: p.id }),
      );
    } finally {
      if (previousUrl === undefined) delete process.env.OWL_REASONER_URL;
      else process.env.OWL_REASONER_URL = previousUrl;
    }
  });
});
