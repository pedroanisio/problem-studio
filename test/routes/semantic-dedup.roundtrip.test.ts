// Integration tests for FRAME Phase 1a semantic near-duplicate detection over
// real HTTP + persistence. PALS's LAW — the verdict is not trusted from the
// response; the deduplication_results audit row is read back from the DB.
//
// The tier is flag-only: a curated-equivalence match ACCEPTS the row (201) and
// records an `entity_equivalence` audit row with human_review_required=true. It
// must NEVER 409 (that is the exact-hash gate's job, tested in dedup.roundtrip).
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, pool, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const newProblem = async () =>
    (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })).json();
  const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  return { app, pool, jwt, newProblem, post };
}

const claim = (problemId: string, statement: string, subject?: string, predicate?: string) => ({
  problemId,
  agentId: "agent-1",
  statement,
  domainContext: "physics",
  kind: "empirical",
  falsifier: "a concrete counterexample would refute this",
  confidenceLevel: "high",
  ...(subject ? { subject } : {}),
  ...(predicate ? { predicate } : {}),
});

const auditFor = async (pool: any, sourceId: string) =>
  (await pool.query(`select * from "deduplication_results" where "source_id" = $1`, [sourceId])).rows;

describe("FRAME Phase 1a semantic near-duplicate detection", () => {
  it("flags an equivalent entity + property as a potential duplicate, accepting the row", async () => {
    const { pool, newProblem, post } = await ctx();
    const p = await newProblem();
    // curated equivalences within this problem
    expect((await post("/entity-equivalences", { problemId: p.id, entityA: "light", entityB: "speedOfLight", confidence: 0.94, assertedByAgentId: "agent-1" })).statusCode).toBe(201);
    expect((await post("/property-equivalences", { problemId: p.id, propertyA: "velocity", propertyB: "constancy", confidence: 0.9, assertedByAgentId: "agent-1" })).statusCode).toBe(201);

    const a = await post("/claims", claim(p.id, "Light travels at constant velocity c.", "light", "velocity"));
    expect(a.statusCode, a.body).toBe(201);
    const aId = a.json().id;

    // hash-distinct statement, but semantically equivalent triple
    const b = await post("/claims", claim(p.id, "The speed of light is invariant in vacuum.", "speedOfLight", "constancy"));
    expect(b.statusCode, b.body).toBe(201); // accepted, NOT 409
    const bId = b.json().id;

    const rows = await auditFor(pool, bId);
    expect(rows).toHaveLength(1);
    expect(rows[0].match_type).toBe("entity_equivalence");
    expect(rows[0].target_id).toBe(aId);
    expect(rows[0].human_review_required).toBe(true);
    expect(rows[0].checked_by_method).toBe("semantic_equivalence_v1");
    expect(Number(rows[0].confidence)).toBeCloseTo(0.9, 2); // min(0.94, 0.9)
  });

  it("flags an identical subject+predicate (different statement) at confidence 1", async () => {
    const { pool, newProblem, post } = await ctx();
    const p = await newProblem();
    const a = await post("/claims", claim(p.id, "Mercury advances 43 arc-seconds per century.", "mercury", "perihelionPrecession"));
    const b = await post("/claims", claim(p.id, "Mercury's orbit precesses by 43 seconds of arc each century.", "mercury", "perihelionPrecession"));
    expect(b.statusCode, b.body).toBe(201);
    const rows = await auditFor(pool, b.json().id);
    expect(rows[0].match_type).toBe("entity_equivalence");
    expect(rows[0].target_id).toBe(a.json().id);
    expect(Number(rows[0].confidence)).toBe(1);
  });

  it("records no_match when a triple shares no equivalence (distinct tokens)", async () => {
    const { pool, newProblem, post } = await ctx();
    const p = await newProblem();
    await post("/claims", claim(p.id, "Energy is conserved.", "energy", "conservation"));
    const b = await post("/claims", claim(p.id, "Momentum is conserved.", "momentum", "conservation"));
    expect(b.statusCode, b.body).toBe(201);
    const rows = await auditFor(pool, b.json().id);
    expect(rows[0].match_type).toBe("no_match");
    expect(rows[0].human_review_required).toBe(false);
  });

  it("an exact-hash duplicate still 409s even when triples are present (gates take precedence)", async () => {
    const { newProblem, post } = await ctx();
    const p = await newProblem();
    await post("/claims", claim(p.id, "Spacetime is curved by mass.", "spacetime", "curvature"));
    const dup = await post("/claims", claim(p.id, "spacetime is curved by mass", "spacetime", "curvature"));
    expect(dup.statusCode, dup.body).toBe(409); // exact-hash gate fires before the semantic tier
    expect(dup.json().title).toBe("duplicate_resource");
  });

  it("a claim with no triple is unaffected (hash-only path → no_match)", async () => {
    const { pool, newProblem, post } = await ctx();
    const p = await newProblem();
    const a = await post("/claims", claim(p.id, "A claim with no canonical triple."));
    expect(a.statusCode, a.body).toBe(201);
    const rows = await auditFor(pool, a.json().id);
    expect(rows[0].match_type).toBe("no_match");
  });
});
