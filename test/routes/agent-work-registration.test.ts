// Regression for the T2 gaps:
//   G3 — Agent registration was over-constrained: first_seen/last_seen were
//        NOT NULL and there was no first-class `model` column, so an AI agent
//        could not be registered from identity alone (name + model).
//   G4 — work_kind lacked computational-research artifact kinds
//        (code-repository, database, unpublished).
//
// Exercises the full stack (Zod create schema + nullable columns + new enum
// values) via the pg-mem harness.
import { beforeEach, describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  return { app, jwt };
}

describe("agent registration (G3)", () => {
  it("registers an AI agent from identity alone — no first/lastSeen, with a model", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "ai_model", name: "Claude Opus 4.8", model: "claude-opus-4-8" },
    });
    expect(res.statusCode, res.body).toBe(201);
    const row = res.json();
    expect(row.model).toBe("claude-opus-4-8");
    expect(row.firstSeen ?? null).toBeNull();
    expect(row.lastSeen ?? null).toBeNull();
  });

  it("still accepts an agent that supplies an activity window", async () => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "POST",
      url: "/agents",
      headers: auth(jwt),
      payload: { type: "human", name: "Ada", firstSeen: "2026-06-01T00:00:00.000Z", lastSeen: "2026-06-02T00:00:00.000Z" },
    });
    expect(res.statusCode, res.body).toBe(201);
  });
});

describe("work kind taxonomy (G4)", () => {
  it.each(["code-repository", "database", "unpublished"])("persists a %s work", async (kind) => {
    const { app, jwt } = await ctx();
    const res = await app.inject({
      method: "POST",
      url: "/works",
      headers: auth(jwt),
      payload: { kind, title: `a ${kind}` },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().kind).toBe(kind);
  });
});
