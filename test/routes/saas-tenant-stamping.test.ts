import { beforeEach, describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { premiseSession } from "../_helpers/premiseSession.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
let seq = 0;

const suffix = () => `saas-${Date.now()}-${seq++}`;

beforeEach(() => __resetRateLimit());

async function createTenantFixtures() {
  const { app, signTestJwt } = await getRouteHarness();
  const s = suffix();
  const jwt = await signTestJwt({
    tenant_id: "test-tenant_id",
    role: "researcher",
    roles: ["researcher", "admin"],
    sub: `tenant-fixture-${s}`,
  });
  const problem = (await app.inject({
    method: "POST",
    url: "/problems",
    headers: auth(jwt),
    payload: { title: `Tenant problem ${s}`, domain: "d", target: "t" },
  })).json();
  const agent = (await app.inject({
    method: "POST",
    url: "/agents",
    headers: auth(jwt),
    payload: { type: "human", name: `Tenant Agent ${s}` },
  })).json();
  return { app, signTestJwt, jwt, problem, agent, s };
}

async function createClaim(app: any, jwt: string, problemId: string, agentId: string, statement: string) {
  const res = await app.inject({
    method: "POST",
    url: "/claims",
    headers: auth(jwt),
    payload: {
      problemId,
      agentId,
      statement,
      domainContext: "dc",
      kind: "empirical",
      falsifier: "a concrete counterexample would refute this",
      confidenceLevel: "low",
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe("SaaS tenant stamping expand phase", () => {
  it("stamps root and directly tenant-owned creates from the request tenant", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });

    const problem = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Tenant stamped", domain: "d", target: "t" },
    });
    expect(problem.statusCode, problem.body).toBe(201);
    expect(problem.json().tenantId).toBe("test-tenant_id");

    const agent = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "human", name: "Tenant Agent" },
    });
    expect(agent.statusCode, agent.body).toBe(201);
    expect(agent.json().tenantId).toBe("test-tenant_id");

    const work = await app.inject({
      method: "POST",
      url: "/works",
      headers: auth(jwt),
      payload: { kind: "unpublished", title: "Tenant Work" },
    });
    expect(work.statusCode, work.body).toBe(201);
    expect(work.json().tenantId).toBe("test-tenant_id");

    const verdictProblem = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: `Verdict ${suffix()}`, domain: "d", target: "t", problemVerdict: "V:RUV" },
    });
    expect(verdictProblem.statusCode, verdictProblem.body).toBe(201);
    expect(verdictProblem.json().tenantId).toBe("test-tenant_id");
  });

  it("stamps problem-scoped and parent-scoped creates from their tenant-owned parent", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });

    const problem = (await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Parent tenant", domain: "d", target: "t" },
    })).json();
    const agent = (await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "human", name: "Verifier" },
    })).json();

    const claim = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: {
        problemId: problem.id,
        agentId: agent.id,
        statement: "Tenant-bound claim",
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
        confidenceLevel: "low",
      },
    });
    expect(claim.statusCode, claim.body).toBe(201);
    expect(claim.json().tenantId).toBe("test-tenant_id");

    const verification = await app.inject({
      method: "POST",
      url: "/verifications",
      headers: auth(jwt),
      payload: {
        claimId: claim.json().id,
        verifiedByAgentId: agent.id,
        verifiedAt: "2026-06-05T00:00:00.000Z",
        verificationMethod: "manual",
        result: true,
        confidenceFromVerification: "verified",
      },
    });
    expect(verification.statusCode, verification.body).toBe(201);
    expect(verification.json().tenantId).toBe("test-tenant_id");
  });

  it("filters lists by tenant and lets ops admins inspect across tenants", async () => {
    const { app, signTestJwt, problem } = await createTenantFixtures();
    const tenantB = await signTestJwt({ tenant_id: "tenant-B", role: "viewer", roles: ["viewer"] });
    const admin = await signTestJwt({ tenant_id: "tenant-B", role: "ops_admin", roles: ["admin", "viewer"] });

    const hiddenList = await app.inject({ method: "GET", url: "/problems", headers: auth(tenantB) });
    expect(hiddenList.statusCode, hiddenList.body).toBe(200);
    expect(hiddenList.json().items.some((row: { id: string }) => row.id === problem.id)).toBe(false);

    const deniedGet = await app.inject({ method: "GET", url: `/problems/${problem.id}`, headers: auth(tenantB) });
    expect(deniedGet.statusCode, deniedGet.body).toBe(403);

    const adminGet = await app.inject({ method: "GET", url: `/problems/${problem.id}`, headers: auth(admin) });
    expect(adminGet.statusCode, adminGet.body).toBe(200);
    expect(adminGet.json().id).toBe(problem.id);

    // (Pagination values must now be in range — this assertion is about the ops
    // admin seeing across tenants, not about clamping.)
    const adminList = await app.inject({ method: "GET", url: "/problems?limit=200&offset=0", headers: auth(admin) });
    expect(adminList.statusCode, adminList.body).toBe(200);
    expect(adminList.json().items.some((row: { id: string }) => row.id === problem.id)).toBe(true);
  });

  it("fails closed before cross-tenant mutation or deletion", async () => {
    const { app, signTestJwt, problem } = await createTenantFixtures();
    const tenantBWriter = await signTestJwt({ tenant_id: "tenant-B", role: "researcher", roles: ["researcher"] });

    const deniedPatch = await app.inject({
      method: "PATCH",
      url: `/problems/${problem.id}`,
      headers: auth(tenantBWriter),
      payload: { description: "cross tenant patch" },
    });
    expect(deniedPatch.statusCode, deniedPatch.body).toBe(403);

    const deniedDelete = await app.inject({ method: "DELETE", url: `/problems/${problem.id}`, headers: auth(tenantBWriter) });
    expect(deniedDelete.statusCode, deniedDelete.body).toBe(403);

    const verdictUpdate = await app.inject({
      method: "PATCH",
      url: `/problems/${problem.id}`,
      headers: auth(await signTestJwt({
        tenant_id: "test-tenant_id",
        role: "researcher",
        roles: ["researcher", "admin"],
        sub: `verdict-update-${suffix()}`,
      })),
      payload: { problemVerdict: "V:RUV" },
    });
    expect(verdictUpdate.statusCode, verdictUpdate.body).toBe(200);
    expect(verdictUpdate.json().problemVerdict).toBe("V:RUV");
  });

  it("fails closed on legacy rows that have no tenant stamp", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: `legacy-missing-tenant-${suffix()}`,
    });

    const read = await app.inject({ method: "GET", url: "/problems/p-idem", headers: auth(jwt) });
    expect(read.statusCode, read.body).toBe(403);

    const childCreate = await app.inject({
      method: "POST",
      url: "/claims",
      headers: auth(jwt),
      payload: {
        problemId: "p-idem",
        agentId: "agent-1",
        statement: `Legacy parent has no tenant ${suffix()}`,
        domainContext: "dc",
        kind: "empirical",
        falsifier: "a concrete counterexample would refute this",
      },
    });
    expect(childCreate.statusCode, childCreate.body).toBe(422);
    expect(childCreate.json().title).toBe("reference_not_found");
  });

  it("stamps parent-mapped tenant resources from claims, facts, and clauses", async () => {
    const { app, signTestJwt, jwt, problem, agent, s } = await createTenantFixtures();
    const jwt2 = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: `tenant-fixture-${s}-2`,
    });
    const jwt3 = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: `tenant-fixture-${s}-3`,
    });
    const jwt4 = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: `tenant-fixture-${s}-4`,
    });
    const claimA = await createClaim(app, jwt, problem.id, agent.id, `Tenant claim A ${s}`);
    const claimB = await createClaim(app, jwt, problem.id, agent.id, `Tenant claim B ${s}`);

    const factA = await app.inject({
      method: "POST",
      url: "/facts",
      headers: auth(jwt),
      payload: { problemId: problem.id, statement: `Tenant fact A ${s}`, domainContext: "dc", kind: "given" },
    });
    expect(factA.statusCode, factA.body).toBe(201);

    const factB = await app.inject({
      method: "POST",
      url: "/facts",
      headers: auth(jwt2),
      payload: { problemId: problem.id, statement: `Tenant fact B ${s}`, domainContext: "dc", kind: "given" },
    });
    expect(factB.statusCode, factB.body).toBe(201);

    const factRelationship = await app.inject({
      method: "POST",
      url: "/fact-relationships",
      headers: auth(jwt2),
      payload: {
        factId1: factA.json().id,
        factId2: factB.json().id,
        relationshipType: "supports",
        description: "same tenant facts",
      },
    });
    expect(factRelationship.statusCode, factRelationship.body).toBe(201);
    expect(factRelationship.json().tenantId).toBe("test-tenant_id");

    const resolution = await app.inject({
      method: "POST",
      url: "/claim-resolutions",
      headers: auth(jwt2),
      payload: {
        claimId: claimA.id,
        resolvedByAgentId: agent.id,
        resolvedAt: "2026-06-05T00:00:00.000Z",
        outcome: "proven",
      },
    });
    expect(resolution.statusCode, resolution.body).toBe(201);
    expect(resolution.json().tenantId).toBe("test-tenant_id");

    const dispute = await app.inject({
      method: "POST",
      url: "/disputes",
      headers: auth(jwt2),
      payload: {
        claimId1: claimA.id,
        claimId2: claimB.id,
        openedByAgentId: agent.id,
        openedAt: "2026-06-05T00:00:00.000Z",
        description: "same tenant claims",
      },
    });
    expect(dispute.statusCode, dispute.body).toBe(201);
    expect(dispute.json().tenantId).toBe("test-tenant_id");

    const claimRelationship = await app.inject({
      method: "POST",
      url: "/claim-relationships",
      headers: auth(jwt3),
      payload: {
        problemId: problem.id,
        fromClaimId: claimA.id,
        toClaimId: claimB.id,
        type: "supports",
        rationale: "same tenant claims",
      },
    });
    expect(claimRelationship.statusCode, claimRelationship.body).toBe(201);
    expect(claimRelationship.json().tenantId).toBe("test-tenant_id");

    // ADR-0021: promoting an edge INTO depends_on is a premise-bearing write.
    const post3 = (url: string, payload?: unknown) =>
      app.inject({ method: "POST", url, headers: auth(jwt3), payload });
    const updatedRelationship = await app.inject({
      method: "PATCH",
      url: `/claim-relationships/${claimRelationship.json().id}`,
      headers: auth(jwt3),
      payload: {
        type: "depends_on",
        frameSessionId: await premiseSession(post3 as never, problem.id, claimA.agentId ?? "agent-1").accept(claimB.id),
      },
    });
    expect(updatedRelationship.statusCode, updatedRelationship.body).toBe(200);
    expect(updatedRelationship.json().type).toBe("depends_on");

    const clause = await app.inject({
      method: "POST",
      url: "/clauses",
      headers: auth(jwt2),
      // CL:PRE is not verdict-critical, so CS:SAT needs no bound claim (ADR-0035);
      // tenant stamping, not the verdict, is the subject here.
      payload: { problemId: problem.id, type: "CL:PRE", statement: `Tenant clause ${s}` },
    });
    expect(clause.statusCode, clause.body).toBe(201);

    const clauseUpdate = await app.inject({
      method: "POST",
      url: "/clause-status-updates",
      headers: auth(jwt3),
      payload: {
        clauseId: clause.json().id,
        status: "CS:SAT",
        evidence: "E:PRF",
        at: "2026-06-05T00:00:00.000Z",
      },
    });
    expect(clauseUpdate.statusCode, clauseUpdate.body).toBe(201);
    expect(clauseUpdate.json().tenantId).toBe("test-tenant_id");

    const fallbackEvidenceUpdate = await app.inject({
      method: "POST",
      url: "/clause-status-updates",
      headers: auth(jwt4),
      payload: {
        clauseId: clause.json().id,
        status: "CS:VIO",
        at: "2026-06-05T00:01:00.000Z",
      },
    });
    expect(fallbackEvidenceUpdate.statusCode, fallbackEvidenceUpdate.body).toBe(201);
    expect(fallbackEvidenceUpdate.json().tenantId).toBe("test-tenant_id");

    const changedClause = await app.inject({
      method: "PATCH",
      url: `/clauses/${clause.json().id}`,
      headers: auth(jwt3),
      payload: { type: "CL:EXT" },
    });
    expect(changedClause.statusCode, changedClause.body).toBe(200);
    expect(changedClause.json().type).toBe("CL:EXT");

    const deletedClause = await app.inject({
      method: "DELETE",
      url: `/clauses/${clause.json().id}`,
      headers: auth(jwt3),
    });
    expect(deletedClause.statusCode, deletedClause.body).toBe(204);
  });
});
