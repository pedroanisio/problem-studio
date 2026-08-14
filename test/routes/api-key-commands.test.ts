// TDD (red) — field report 2026-08-14 (frame-front via frame-sdk relay), root
// cause: the command pipeline hardcodes authenticate(req, ["bearerAuth"]) and
// ignores the POLICIES registry, which grants BOTH schemes (bearer JWT +
// tenant x-api-key) to every tenant-realm command. The F2 fix ("an x-api-key
// caller hit a 401 wall on every hand-written route") reached routePreamble
// but never the generated command pipeline, so POST /studios, /questions and
// the session commands still refuse API keys while the raw CRUD surface — the
// SAME data, same roles — accepts them. Enforcement must follow the policy
// registry; the spec declaration then tells the truth for all six offenders.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function apiKeyCtx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const ops = { authorization: "Bearer " + (await signTestJwt({ role: "ops_admin", roles: ["ops_admin"], sub: `ops-${sub}` })) };
  const tenantId = `keycmd-${sub}`;
  const provision = await app.inject({
    method: "POST",
    url: "/admin/tenants",
    headers: ops,
    payload: { id: tenantId, name: tenantId, ownerUserId: `owner-${sub}` },
  });
  expect([201, 409]).toContain(provision.statusCode);
  const issued = await app.inject({
    method: "POST",
    url: `/admin/tenants/${tenantId}/api-keys`,
    headers: ops,
    payload: { label: "cmd" },
  });
  expect(issued.statusCode, issued.body).toBe(201);
  const key = issued.json().key as string;
  const headers = { "x-api-key": key };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  return { post };
}

describe("tenant commands accept the tenant API key (POLICIES is the law)", () => {
  it("POST /problems then POST /studios and /questions all succeed on x-api-key alone", async () => {
    const { post } = await apiKeyCtx("basic");
    const problem = await post("/problems", { title: "api-key commands", domain: "d", target: "t" });
    expect(problem.statusCode, problem.body).toBe(201);
    const problemId = problem.json().id as string;

    const studio = await post("/studios", { problemId, name: "studio-by-key", goal: "prove it works by key" });
    expect(studio.statusCode, studio.body).toBe(201);

    const session = await post(`/studios/${studio.json().id}/sessions`, { studioId: studio.json().id, sessionFile: "run-by-key.json" });
    expect([200, 201]).toContain(session.statusCode);

    const question = await post("/questions", { problemId, question: "does the key work?", priority: "medium" });
    expect(question.statusCode, question.body).toBe(201);

    const resolved = await post(`/questions/${question.json().id}/resolve`, { questionId: question.json().id });
    expect([200, 201]).toContain(resolved.statusCode);
  });

  it("a missing credential is still refused (the gate moved, it did not open)", async () => {
    const { app } = await getRouteHarness();
    const bare = await app.inject({ method: "POST", url: "/studios", payload: { problemId: "p", name: "s" } });
    expect(bare.statusCode).toBe(401);
  });
});
