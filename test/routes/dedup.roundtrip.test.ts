// Integration tests for FRAME Phase 0 deduplication over real HTTP + persistence.
// Verifies the gate end-to-end (PALS's LAW — the 409 is not trusted until the
// audit trail and the persisted canonical columns are read back):
//   • first create stamps canonical_form/hash and writes a `no_match` audit row
//   • an exact (and whitespace/case-variant) restatement in the same problem 409s
//     as duplicate_resource and writes an `exact_hash` audit row
//   • the same statement in a DIFFERENT problem is accepted (scope is per-problem)
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, pool, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const newProblem = async () =>
    (await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })).json();
  return { app, pool, jwt, newProblem };
}

const claimPayload = (problemId: string, statement: string) => ({
  problemId,
  agentId: "agent-1",
  statement,
  domainContext: "physics",
  kind: "empirical",
  falsifier: "a concrete counterexample would refute this",
  confidenceLevel: "high",
});

describe("FRAME Phase 0 deduplication", () => {
  it("first create stamps canonical columns and logs a no_match audit row", async () => {
    const { app, pool, jwt, newProblem } = await ctx();
    const problem = await newProblem();
    const res = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: claimPayload(problem.id, "Mercury's perihelion advances 43 arc-seconds per century."),
    });
    expect(res.statusCode, res.body).toBe(201);
    const claim = res.json();
    expect(claim.canonicalForm).toBe("mercury's perihelion advances 43 arc-seconds per century");
    expect(claim.canonicalHashValue).toMatch(/^[0-9a-f]{64}$/);
    expect(Number(claim.deduplicationConfidence)).toBe(1); // numeric(3,2)=1.00; pg-mem renders "1"
    expect(claim.deduplicatedAt).toBeTruthy();

    const audit = await pool.query(
      `select * from "deduplication_results" where "source_id" = $1`,
      [claim.id],
    );
    expect(audit.rows.length).toBe(1);
    expect(audit.rows[0].match_type).toBe("no_match");
    expect(audit.rows[0].target_id).toBeNull();
    expect(audit.rows[0].checked_by_method).toBe("hash_v1");
  });

  it("rejects an exact duplicate in the same problem with 409 duplicate_resource", async () => {
    const { app, pool, jwt, newProblem } = await ctx();
    const problem = await newProblem();
    const first = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: claimPayload(problem.id, "Light travels at constant velocity c."),
    });
    expect(first.statusCode, first.body).toBe(201);
    const firstId = first.json().id;

    // A whitespace/case variant of the same statement must collide.
    const dup = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: claimPayload(problem.id, "  LIGHT travels   at constant velocity c  "),
    });
    expect(dup.statusCode, dup.body).toBe(409);
    expect(dup.json().title).toBe("duplicate_resource");
    expect(dup.json().detail).toContain(firstId); // the existing row is named

    const audit = await pool.query(
      `select * from "deduplication_results" where "match_type" = 'exact_hash' and "target_id" = $1`,
      [firstId],
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(1);
  });

  it("accepts the same statement under a different problem (scope is per-problem)", async () => {
    const { app, jwt, newProblem } = await ctx();
    const p1 = await newProblem();
    const p2 = await newProblem();
    const statement = "Energy is conserved in a closed system.";
    const a = await app.inject({ method: "POST", url: "/claims", headers: auth(jwt), payload: claimPayload(p1.id, statement) });
    const b = await app.inject({ method: "POST", url: "/claims", headers: auth(jwt), payload: claimPayload(p2.id, statement) });
    expect(a.statusCode, a.body).toBe(201);
    expect(b.statusCode, b.body).toBe(201);
    expect(a.json().canonicalHashValue).toBe(b.json().canonicalHashValue); // same hash, different scope
  });

  it("applies the same gate to facts", async () => {
    const { app, jwt, newProblem } = await ctx();
    const problem = await newProblem();
    const factPayload = (s: string) => ({ problemId: problem.id, statement: s, domainContext: "math", kind: "definitional" });
    const first = await app.inject({ method: "POST", url: "/facts", headers: auth(jwt), payload: factPayload("Two plus two equals four.") });
    expect(first.statusCode, first.body).toBe(201);
    const dup = await app.inject({ method: "POST", url: "/facts", headers: auth(jwt), payload: factPayload("two plus two equals four") });
    expect(dup.statusCode, dup.body).toBe(409);
    expect(dup.json().title).toBe("duplicate_resource");
  });
});
