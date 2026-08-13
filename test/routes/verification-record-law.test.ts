// Gap-closure (SURFACE_GAP_AUDIT §4.3): VRF requires a passing Verification
// record — the `Verification verifies Claim` edge becomes a precondition, not
// just a recordable fact. Also covers the transition matrix at the route
// boundary (§4.5), the ClaimTransitioned outbox event (§4.4), and the
// session-boundary stability law (audit §6 wire-up).
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { eventsOutbox } from "../../src/generated/db/schema.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
const iso = "2026-01-01T00:00:00.000Z";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `verification-law ${sub}`, domain: "d", target: "t" })).json();
  const claim = async (statement: string) =>
    (
      await post("/claims", {
        problemId: problem.id,
        agentId: "agent-1",
        statement,
        domainContext: "dc",
        kind: "empirical",
        qualityStatus: "CNJ",
      })
    ).json();
  const evidence = (claimId: string) =>
    post("/evidence", {
      problemId: problem.id,
      claimId,
      supports: true,
      kind: "derivation",
      evidenceType: "E:PRF",
      addedByAgentId: "agent-1",
      addedAt: iso,
      note: "in-session proof",
    });
  return { app, post, patch, get, problem, claim, evidence };
}

async function outboxEvents(name: string): Promise<Array<Record<string, any>>> {
  // Imported lazily: src/generated/db.js binds its pool at module load, and the
  // harness injects the pg-mem pool only when getRouteHarness() boots the app.
  const { currentDb } = await import("../../src/generated/db.js");
  const rows = await (currentDb().select().from(eventsOutbox) as any).where(eq(eventsOutbox.eventName, name));
  return rows as Array<Record<string, any>>;
}

describe("verification-record law at the claim boundary", () => {
  it("rejects VRF with qualifying evidence but no verification record", async () => {
    const { claim, evidence, patch } = await ctx("no-verification");
    const c = await claim("Claim with evidence but no verification.");
    expect((await evidence(c.id)).statusCode).toBe(201);

    const res = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.body).toMatch(/verification/i);
  });

  it("rejects VRF when the only verification record failed", async () => {
    const { claim, evidence, patch, post } = await ctx("failed-verification");
    const c = await claim("Claim whose verification failed.");
    expect((await evidence(c.id)).statusCode).toBe(201);
    const v = await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS recheck",
      result: false,
      confidenceFromVerification: "low",
    });
    expect(v.statusCode, v.body).toBe(201);

    const res = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });
    expect(res.statusCode, res.body).toBe(422);
  });

  it("accepts VRF once a passing verification exists and emits ClaimTransitioned", async () => {
    const { claim, evidence, patch, post } = await ctx("passing-verification");
    const c = await claim("Claim verified in-session.");
    expect((await evidence(c.id)).statusCode).toBe(201);
    const v = await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    });
    expect(v.statusCode, v.body).toBe(201);

    const res = await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().qualityStatus).toBe("VRF");

    const events = await outboxEvents("ClaimTransitioned");
    const mine = events.filter((e) => (e.payload as any)?.claimId === c.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.payload).toMatchObject({
      claimId: c.id,
      previousState: "assumed",
      newState: "proven",
      changedByAgentId: "agent-1",
    });
  });
});

describe("claim transition matrix at the route boundary", () => {
  it("blocks demoting an active VRF claim back to ASR", async () => {
    const { claim, evidence, patch, post } = await ctx("vrf-demotion");
    const c = await claim("Verified claim that someone tries to demote.");
    await evidence(c.id);
    await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    });
    expect((await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" })).statusCode).toBe(200);

    const demote = await patch(`/claims/${c.id}`, { qualityStatus: "ASR", changedByAgentId: "agent-1" });
    expect(demote.statusCode, demote.body).toBe(422);
    expect(demote.body).toMatch(/VRF/);
  });

  it("still allows superseding a VRF claim (append-only escape hatch)", async () => {
    const { claim, evidence, patch, post } = await ctx("vrf-supersede");
    const c = await claim("Verified claim that a refinement supersedes.");
    const replacement = await claim("The refined replacement claim.");
    await evidence(c.id);
    await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    });
    expect((await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" })).statusCode).toBe(200);

    const supersede = await patch(`/claims/${c.id}`, {
      lifecycleStatus: "superseded",
      supersededBy: replacement.id,
      supersededAt: iso,
      changedByAgentId: "agent-1",
    });
    expect(supersede.statusCode, supersede.body).toBe(200);
    expect(supersede.json().lifecyclePhase).toBe("SUP");
  });
});

describe("session-boundary stability law", () => {
  it("rejects closing a frame session while a claim is in a transient VRFxCTD state", async () => {
    const { claim, evidence, patch, post, problem } = await ctx("session-boundary");
    const session = (
      await post("/frame-sessions", {
        problemId: problem.id,
        agentId: "agent-1",
        formalizationLevel: "FL-0",
        startedAt: iso,
      })
    ).json();
    expect(session.id).toBeTruthy();

    const c = await claim("Claim left transient at the boundary.");
    await evidence(c.id);
    await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    });
    expect((await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" })).statusCode).toBe(200);
    const transient = await patch(`/claims/${c.id}`, { lifecyclePhase: "CTD", changedByAgentId: "agent-1" });
    expect(transient.statusCode, transient.body).toBe(200);

    const close = await patch(`/frame-sessions/${session.id}`, { terminationReason: "TM-1" });
    expect(close.statusCode, close.body).toBe(422);
    expect(close.body).toMatch(/session boundary/i);

    const stabilize = await patch(`/claims/${c.id}`, { lifecyclePhase: "ACT", changedByAgentId: "agent-1" });
    expect(stabilize.statusCode, stabilize.body).toBe(200);
    const closeAgain = await patch(`/frame-sessions/${session.id}`, { terminationReason: "TM-1" });
    expect(closeAgain.statusCode, closeAgain.body).toBe(200);
  });

  it("applies the same law when a session is closed via verdict or created already-closed", async () => {
    const { claim, evidence, patch, post, problem } = await ctx("session-boundary-verdict");
    const session = (
      await post("/frame-sessions", { problemId: problem.id, agentId: "agent-1", formalizationLevel: "FL-0", startedAt: iso })
    ).json();

    const c = await claim("Second transient claim at the boundary.");
    await evidence(c.id);
    await post("/verifications", {
      claimId: c.id,
      verifiedByAgentId: "agent-1",
      verifiedAt: iso,
      verificationMethod: "CAS check",
      result: true,
      confidenceFromVerification: "verified",
    });
    expect((await patch(`/claims/${c.id}`, { qualityStatus: "VRF", changedByAgentId: "agent-1" })).statusCode).toBe(200);
    expect((await patch(`/claims/${c.id}`, { lifecyclePhase: "CTD", changedByAgentId: "agent-1" })).statusCode).toBe(200);

    // Closing by recording a session verdict is a boundary too.
    const closeViaVerdict = await patch(`/frame-sessions/${session.id}`, { verdict: "V:RUV" });
    expect(closeViaVerdict.statusCode, closeViaVerdict.body).toBe(422);

    // Creating a session that is ALREADY closed crosses the same boundary.
    const bornClosed = await post("/frame-sessions", {
      problemId: problem.id,
      agentId: "agent-1",
      formalizationLevel: "FL-0",
      startedAt: iso,
      terminationReason: "TM-1",
    });
    expect(bornClosed.statusCode, bornClosed.body).toBe(422);
  });
});
