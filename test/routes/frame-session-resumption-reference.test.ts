// A FrameSession's `resumptionId` names the handoff it resumes from. The column
// has a database FK to `resumptions`, so a dangling value can never be stored.
//
// Regression: the reference was declared ADVISORY ("may dangle; accept and
// warn"). The gate let an unknown id through, the FK refused it, and the
// driver's 23503 — wrapped by drizzle-orm, so never translated — surfaced as a
// 500 `escalate`. An agent was told to give up on a request whose fix is to
// name a real resumption. The policy is STRICT: a resumption is written when the
// prior session closes, before any session can resume from it, so there is no
// forward reference to allow for.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

const iso = "2026-01-01T00:00:00.000Z";
beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = { authorization: `Bearer ${jwt}` };
  const send = (method: "POST" | "PATCH", url: string, payload?: unknown) =>
    app.inject({ method, url, headers, payload });

  const problem = (await send("POST", "/problems", { title: `rs ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await send("POST", "/agents", { name: `rs-agent-${sub}`, type: "ai_model" })).json();
  const session = { problemId: problem.id, agentId: agent.id, formalizationLevel: "FL-2", startedAt: iso };
  return { send, session };
}

function expectReferenceRefusal(res: { statusCode: number; body: string; json: () => any }, value: string) {
  expect(res.statusCode, res.body).toBe(422);
  const body = res.json();
  expect(body.code).toBe("ER:REF");
  expect(body.law).toBe("reference-policy:STRICT");
  expect(body.remediation).toMatchObject({ action: "create_referent", resource: "resumptions", businessKey: value });
  expect(body.violations).toEqual([
    expect.objectContaining({ path: "/resumptionId", value, rule: "reference-exists" }),
  ]);
}

describe("FrameSession.resumptionId is a STRICT reference", () => {
  it("PATCH naming an unknown resumption is a 422 create_referent, not a 500", async () => {
    const { send, session } = await ctx("patch");
    const created = await send("POST", "/frame-sessions", session);
    expect(created.statusCode, created.body).toBe(201);

    const missing = randomUUID();
    const res = await send("PATCH", `/frame-sessions/${created.json().id}`, { resumptionId: missing });
    expectReferenceRefusal(res, missing);
  });

  it("POST naming an unknown resumption is refused the same way", async () => {
    const { send, session } = await ctx("post");
    const missing = randomUUID();
    const res = await send("POST", "/frame-sessions", { ...session, resumptionId: missing });
    expectReferenceRefusal(res, missing);
  });
});
