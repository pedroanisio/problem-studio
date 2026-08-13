// Gap-closure (SURFACE_GAP_AUDIT §4.2): the Trial → GateRecord edge
// (gate_records.trialId) and the enforceable slice of the gate protocol —
// frame-method §3.1 scopes GT-3 to the V:SOL verdict ("GT-3 verification (for
// V:SOL)"), so V:SOL is unreachable without an auditable GT-3 gate record,
// on both the clause-driven recompute path and the direct PATCH path. Also
// covers the ProblemVerdictChanged outbox event (§4.4).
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
  const problem = (await post("/problems", { title: `gate-protocol ${sub}`, domain: "d", target: "t" })).json();
  const gate = (body: Record<string, unknown>) =>
    post("/gate-records", { problemId: problem.id, gate: "GT-3", tool: "TL:FV", query: "verify solution", result: "holds", ...body });
  const satisfyClause = async () => {
    const clause = (await post("/clauses", { problemId: problem.id, type: "CL:UNV", statement: "the object exists for all n" })).json();
    const update = await post("/clause-status-updates", { clauseId: clause.id, status: "CS:SAT", evidence: "E:PRF", at: iso });
    expect(update.statusCode, update.body).toBe(201);
    return clause;
  };
  return { app, post, patch, get, problem, gate, satisfyClause };
}

async function outboxEvents(name: string): Promise<Array<Record<string, any>>> {
  // Imported lazily: src/generated/db.js binds its pool at module load, and the
  // harness injects the pg-mem pool only when getRouteHarness() boots the app.
  const { currentDb } = await import("../../src/generated/db.js");
  const rows = await (currentDb().select().from(eventsOutbox) as any).where(eq(eventsOutbox.eventName, name));
  return rows as Array<Record<string, any>>;
}

describe("Trial → GateRecord edge", () => {
  it("accepts a gate record linked to an existing trial and round-trips trialId", async () => {
    const { post, get, problem, gate } = await ctx("trial-edge");
    const trial = (
      await post("/trials", {
        problemId: problem.id,
        agentId: "agent-1",
        timestamp: iso,
        strategy: { type: "ST:CON", description: "construct the witness", basis: "SB:TXT", novelty: "NV:NEW" },
        execution: {
          stepsCompleted: 1,
          stepsTotal: 1,
          haltedReason: "HR:CMP",
          steps: [{ index: 0, action: "construct", status: "ASR", evidence: "E:CMP" }],
        },
        outcome: "TO:PAR",
      })
    ).json();
    expect(trial.id, JSON.stringify(trial)).toBeTruthy();

    const created = await gate({ gate: "GT-2", tool: "TL:CAS", trialId: trial.id });
    expect(created.statusCode, created.body).toBe(201);
    expect((await get(`/gate-records/${created.json().id}`)).json().trialId).toBe(trial.id);
  });

  it("rejects a gate record naming a nonexistent trial", async () => {
    const { gate } = await ctx("trial-edge-missing");
    const created = await gate({ gate: "GT-2", tool: "TL:CAS", trialId: "trial-does-not-exist" });
    expect(created.statusCode, created.body).toBe(422);
  });
});

describe("GT-3 gates V:SOL (frame-method §3.1)", () => {
  it("clause satisfaction without GT-3 derives V:RUV, not V:SOL", async () => {
    const { get, problem, satisfyClause } = await ctx("no-gt3");
    await satisfyClause();

    const row = (await get(`/problems/${problem.id}`)).json();
    expect(row.problemVerdict).toBe("V:RUV");
    expect(row.verdictBasis).toMatch(/GT-3/);
  });

  it("clause satisfaction with a GT-3 gate record derives V:SOL and emits ProblemVerdictChanged", async () => {
    const { get, problem, gate, satisfyClause } = await ctx("with-gt3");
    expect((await gate({})).statusCode).toBe(201);
    await satisfyClause();

    const row = (await get(`/problems/${problem.id}`)).json();
    expect(row.problemVerdict).toBe("V:SOL");
    expect(Number(row.verdictConfidence)).toBe(1);

    const events = await outboxEvents("ProblemVerdictChanged");
    const mine = events.filter((e) => (e.payload as any)?.problemId === problem.id);
    expect(mine.length).toBeGreaterThanOrEqual(1);
    expect(mine.at(-1)!.payload).toMatchObject({ problemId: problem.id, problemVerdict: "V:SOL" });
  });

  it("rejects a direct PATCH to V:SOL when no GT-3 gate record exists", async () => {
    const { patch, problem, satisfyClause } = await ctx("patch-no-gt3");
    await satisfyClause();

    const res = await patch(`/problems/${problem.id}`, { problemVerdict: "V:SOL" });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.body).toMatch(/GT-3/);
  });
});
