// EntityDef.uniqueBy is a COMPOSITE natural key: a create is refused only when an
// existing row matches on EVERY key field.
//
// Regression: the guard chained `.where()` once per field, and a later `.where()`
// replaces the earlier one, so only the LAST field was compared. For
// SessionAssessment (uniqueBy [frameSessionId, claimId]) that made a claim
// disposable in one session only, ever: a second session reviewing the same
// claim got 409 pointing at the FIRST session's row — breaking the rule that
// every session starts from a clean slate and must dispose its own premises.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });

  const problem = (await post("/problems", { title: `ub ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `ub-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", {
      problemId: problem.id, agentId: agent.id, statement: `claim ${sub}`, domainContext: "meta",
      kind: "empirical", falsifier: "a concrete counterexample would refute this",
    })
  ).json();
  const session = async () =>
    (await post("/frame-sessions", { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso })).json();
  const dispose = (frameSessionId: string, disposition = "accepted") =>
    post("/session-assessments", { frameSessionId, claimId: claim.id, disposition });
  return { claim, session, dispose };
}

describe("uniqueBy compares every key field", () => {
  it("a second session may dispose a claim the first session already disposed", async () => {
    const { session, dispose } = await ctx("two-sessions");
    const s1 = await session();
    const s2 = await session();

    const first = await dispose(s1.id);
    expect(first.statusCode, first.body).toBe(201);

    const second = await dispose(s2.id, "contested");
    expect(second.statusCode, second.body).toBe(201);
    expect(second.json().frameSessionId).toBe(s2.id);
    expect(second.json().disposition).toBe("contested");
  });

  it("the same session disposing the same claim twice is still a duplicate, naming its own row", async () => {
    const { session, dispose } = await ctx("same-session");
    const s1 = await session();
    const s2 = await session();
    await dispose(s1.id);
    const mine = (await dispose(s2.id)).json();

    const again = await dispose(s2.id);
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().remediation).toMatchObject({ action: "use_existing", id: mine.id });
  });
});
