// Gap-closure (SURFACE_GAP_AUDIT §4.1): creating an Observation FIRES its
// WatchCondition — the watch flips to `triggered`, the effect's deltas are
// applied atomically (frontier / fact), a verdict-moving effect goes through
// the problem-verdict law (never silently bypassing it), and a WatchTriggered
// outbox event records what was applied and what was rejected. A dismissed
// watch records the observation but does not fire.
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
  const problem = (await post("/problems", { title: `watch-firing ${sub}`, domain: "d", target: "t" })).json();
  const watch = async (body: Record<string, unknown>) =>
    (
      await post("/watch-conditions", {
        problemId: problem.id,
        watching: "the literature",
        triggerKind: "frontier-advance",
        ...body,
      })
    ).json();
  const observe = (watchId: string, statement: string, evidenceType = "E:REF") =>
    post("/observations", { problemId: problem.id, watchId, statement, evidenceType, observedAt: iso });
  return { app, post, patch, get, problem, watch, observe };
}

async function outboxEvents(name: string): Promise<Array<Record<string, any>>> {
  // Imported lazily: src/generated/db.js binds its pool at module load, and the
  // harness injects the pg-mem pool only when getRouteHarness() boots the app.
  const { currentDb } = await import("../../src/generated/db.js");
  const rows = await (currentDb().select().from(eventsOutbox) as any).where(eq(eventsOutbox.eventName, name));
  return rows as Array<Record<string, any>>;
}

describe("observation-create fires its watch", () => {
  it("unblocks a direction: watch → triggered, direction takes resultingStatus", async () => {
    const { post, get, problem, watch, observe } = await ctx("unblock");
    const direction = (
      await post("/directions", { problemId: problem.id, directionId: "DIR-1", status: "FR:BLK", label: "blocked route" })
    ).json();
    expect(direction.id, JSON.stringify(direction)).toBeTruthy();

    const w = await watch({ effect: "unblocks-direction", affects: { directionId: "DIR-1" }, resultingStatus: "FR:VIA" });
    const res = await observe(w.id, "The blocking lemma fell.");
    expect(res.statusCode, res.body).toBe(201);

    const body = res.json();
    expect(body.firing).toMatchObject({ triggered: true, effect: "unblocks-direction", watchStatus: "triggered" });
    expect(body.firing.applied).toContainEqual(expect.objectContaining({ type: "direction", id: "DIR-1", status: "FR:VIA" }));

    const watchRow = (await get(`/watch-conditions/${w.id}`)).json();
    expect(watchRow.status).toBe("triggered");
    expect(watchRow.evidenceTypeWhenTriggered).toBe("E:REF");

    const dir = (await get(`/directions/${direction.id}`)).json();
    expect(dir.status).toBe("FR:VIA");
  });

  it("excludes a direction to FR:DED", async () => {
    const { post, get, problem, watch, observe } = await ctx("exclude");
    const direction = (await post("/directions", { problemId: problem.id, directionId: "DIR-X", status: "FR:VIA", label: "doomed" })).json();
    const w = await watch({ triggerKind: "object-excluded", effect: "excludes-direction", affects: { directionId: "DIR-X" } });

    const res = await observe(w.id, "The object cannot exist in this range.");
    expect(res.statusCode, res.body).toBe(201);
    expect((await get(`/directions/${direction.id}`)).json().status).toBe("FR:DED");
  });

  it("confirms and refutes facts", async () => {
    const { post, get, problem, watch, observe } = await ctx("facts");
    const provisional = (
      await post("/facts", { problemId: problem.id, statement: "Reported but unconfirmed result.", domainContext: "dc", kind: "given", provisional: true })
    ).json();
    const doomed = (
      await post("/facts", { problemId: problem.id, statement: "Fact later refuted by peer review.", domainContext: "dc", kind: "given" })
    ).json();

    const confirmWatch = await watch({ triggerKind: "peer-review", effect: "confirms-fact", affects: { factId: provisional.id } });
    const confirm = await observe(confirmWatch.id, "Peer review confirms the result.");
    expect(confirm.statusCode, confirm.body).toBe(201);
    expect(confirm.json().firing.applied).toContainEqual(expect.objectContaining({ type: "fact", id: provisional.id }));
    expect((await get(`/facts/${provisional.id}`)).json().provisional).toBe(false);

    const refuteWatch = await watch({ triggerKind: "peer-review", effect: "refutes-fact", affects: { factId: doomed.id } });
    const refute = await observe(refuteWatch.id, "The claimed counterexample is arithmetic error.", "E:CTR");
    expect(refute.statusCode, refute.body).toBe(201);
    expect((await get(`/facts/${doomed.id}`)).json().truthValue).toBe("false");
  });

  it("routes a solves-problem effect through the verdict law instead of silently setting V:SOL", async () => {
    const { get, problem, watch, observe } = await ctx("solves");
    const w = await watch({ triggerKind: "object-found", effect: "solves-problem", affects: {} });

    const res = await observe(w.id, "An explicit construction was announced.");
    expect(res.statusCode, res.body).toBe(201);
    const firing = res.json().firing;
    expect(firing.triggered).toBe(true);
    expect(firing.rejected).toHaveLength(1);
    expect(firing.rejected[0].type).toBe("problem-verdict");
    expect(firing.rejected[0].reason).toMatch(/V:SOL/);

    // The problem verdict is unchanged — the law held.
    expect((await get(`/problems/${problem.id}`)).json().problemVerdict).toBe("V:UNA");
  });

  it("records rejected deltas when the affected direction or fact does not exist", async () => {
    const { watch, observe } = await ctx("rejected-deltas");
    // No resultingStatus → the effect's default (FR:PRM) applies; the target
    // direction was never created, so the delta is rejected, loudly.
    const w = await watch({ effect: "unblocks-direction", affects: { directionId: "DIR-MISSING" } });
    const res = await observe(w.id, "Advance against a direction that was never registered.");
    expect(res.statusCode, res.body).toBe(201);
    const firing = res.json().firing;
    expect(firing.triggered).toBe(true);
    expect(firing.applied).toEqual([]);
    expect(firing.rejected).toContainEqual(
      expect.objectContaining({ type: "direction", id: "DIR-MISSING", reason: expect.stringContaining("not found") }),
    );

    const factWatch = await watch({ triggerKind: "peer-review", effect: "confirms-fact", affects: { factId: "fact-missing" } });
    const factRes = await observe(factWatch.id, "Confirmation against a fact that was never recorded.");
    expect(factRes.statusCode, factRes.body).toBe(201);
    expect(factRes.json().firing.rejected).toContainEqual(
      expect.objectContaining({ type: "fact", id: "fact-missing", reason: expect.stringContaining("not found") }),
    );
  });

  it("does not fire a dismissed watch", async () => {
    const { patch, get, watch, observe } = await ctx("dismissed");
    const w = await watch({ effect: "unblocks-direction", affects: { directionId: "DIR-NONE" } });
    expect((await patch(`/watch-conditions/${w.id}`, { status: "dismissed" })).statusCode).toBe(200);

    const res = await observe(w.id, "Observation against a dismissed watch.");
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().firing).toMatchObject({ triggered: false, watchStatus: "dismissed" });
    expect((await get(`/watch-conditions/${w.id}`)).json().status).toBe("dismissed");
  });

  it("emits a WatchTriggered outbox event with the applied/rejected deltas", async () => {
    const { post, problem, watch, observe } = await ctx("event");
    await post("/directions", { problemId: problem.id, directionId: "DIR-EV", status: "FR:BLK", label: "ev" });
    const w = await watch({ effect: "advances-frontier", affects: { directionId: "DIR-EV" }, resultingStatus: "FR:PRM" });

    const res = await observe(w.id, "Frontier advanced upstream.");
    expect(res.statusCode, res.body).toBe(201);
    const observationId = res.json().id;

    const events = await outboxEvents("WatchTriggered");
    const mine = events.filter((e) => (e.payload as any)?.watchId === w.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.payload).toMatchObject({
      watchId: w.id,
      observationId,
      problemId: problem.id,
      effect: "advances-frontier",
      evidenceType: "E:REF",
    });
    expect((mine[0]!.payload as any).applied).toContainEqual(expect.objectContaining({ type: "direction", id: "DIR-EV", status: "FR:PRM" }));
  });
});
