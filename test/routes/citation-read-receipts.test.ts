// TDD (red) — ADR-0011: reading receipts (VISION v2: "a reference that was
// never opened is a pointer, not evidence"). Citations gain readAt; the
// sweep counts the unread ones.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const patch = (url: string, payload?: unknown) => app.inject({ method: "PATCH", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `Receipt ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `r-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", { problemId: problem.id, agentId: agent.id, statement: `citing claim ${sub}`, domainContext: "meta", kind: "empirical", falsifier: "a concrete counterexample would refute this" })
  ).json();
  const work = (await post("/works", { kind: "book", title: `W ${sub}`, language: "en" })).json();
  const citation = (extra: Record<string, unknown> = {}) =>
    post("/citations", {
      problemId: problem.id,
      citingClaimId: claim.id,
      citedWorkId: work.id,
      kind: "supports",
      ...extra,
    });
  return { post, patch, get, problem, citation };
}

describe("citation read receipts (ADR-0011)", () => {
  it("readAt is optional, absent-when-unset, and settable by PATCH (the read event)", async () => {
    const { patch, get, citation } = await ctx("roundtrip");
    const created = (await citation()).json();
    expect("readAt" in (await get(`/citations/${created.id}`)).json()).toBe(false);

    const read = await patch(`/citations/${created.id}`, { readAt: "2026-08-14T12:00:00.000Z" });
    expect(read.statusCode, read.body).toBe(200);
    expect((await get(`/citations/${created.id}`)).json().readAt).toBe("2026-08-14T12:00:00.000Z");
  });

  it("the sweep counts unread citations", async () => {
    const { post, patch, citation, problem } = await ctx("count");
    await citation();
    const read = (await citation({ rationale: "second citation" })).json();
    await patch(`/citations/${read.id}`, { readAt: new Date().toISOString() });

    const report = (await post(`/problems/${problem.id}/sweep`, {})).json();
    expect(report.unreadCitations).toBe(1);
  });
});
