// TDD (red) — ADR-0019 Layer 1: ephemeral demo sessions.
//
// A guided demo is only honest if the visitor can WRITE: the product's claim
// is that the server refuses illegal moves, and a read-only tour can only
// assert that, never show it. So each visitor gets a real, isolated, expiring
// tenant cloned from a template — they can break it, and the next visitor
// starts clean.
//
// The surface is anonymous BY NECESSITY (a kiosk visitor has no credential)
// and therefore gated hard: it exists only when DEMO_MODE is on and a template
// is configured, it is capped, and the key it mints expires.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());
afterEach(() => {
  delete process.env.DEMO_MODE;
  delete process.env.DEMO_TEMPLATE_TENANT;
  delete process.env.DEMO_SESSION_TTL_MINUTES;
  delete process.env.DEMO_MAX_ACTIVE_SESSIONS;
});

const opsJwt = (signTestJwt: (c: Record<string, unknown>) => Promise<string>) =>
  signTestJwt({ role: "ops_admin", roles: ["ops_admin"], sub: "ops" });

/**
 * Provision a template tenant (unique per test — the harness DB is shared, so
 * a fixed id would accumulate rows across tests and make counts meaningless)
 * and fill it with a small but real graph.
 */
async function seedTemplate(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const template = `tpl-${sub}`;
  const ops = { authorization: `Bearer ${await opsJwt(signTestJwt)}` };
  await app.inject({ method: "POST", url: "/admin/tenants", headers: ops, payload: { id: template, name: "Template" } });
  const key = (
    await app.inject({ method: "POST", url: `/admin/tenants/${template}/api-keys`, headers: ops, payload: { label: "seed" } })
  ).json().key as string;
  const t = { "x-api-key": key };
  const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers: t, payload });

  const problem = (await post("/problems", { title: `Template case ${sub}`, domain: "meta", target: "t" })).json();
  const agent = (await post("/agents", { name: `template-agent-${sub}`, type: "ai_model" })).json();
  const claim = (
    await post("/claims", {
      problemId: problem.id,
      agentId: agent.id,
      statement: "the bound holds for every admissible input",
      domainContext: "meta",
      kind: "empirical",
      falsifier: "exhibit a concrete counterexample input",
    })
  ).json();
  return { app, ops, template, templateKey: key, problem, agent, claim };
}

function enableDemo(template: string, extra: Record<string, string> = {}) {
  process.env.DEMO_MODE = "on";
  process.env.DEMO_TEMPLATE_TENANT = template;
  for (const [k, v] of Object.entries(extra)) process.env[k] = v;
}

describe("POST /demo/sessions — the gate", () => {
  it("is ABSENT unless DEMO_MODE is on (a normal deployment cannot mint tenants anonymously)", async () => {
    await seedTemplate("gate-off");
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect([403, 404]).toContain(res.statusCode);
  });

  it("refuses when DEMO_MODE is on but no template is configured (never mints an empty demo)", async () => {
    const { app } = await getRouteHarness();
    process.env.DEMO_MODE = "on";
    const res = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect([422, 503]).toContain(res.statusCode);
  });
});

describe("POST /demo/sessions — the session", () => {
  it("mints an isolated, expiring, pre-seeded workspace for an anonymous visitor", async () => {
    const { app, template, claim } = await seedTemplate("mint");
    enableDemo(template, { DEMO_SESSION_TTL_MINUTES: "30" });

    const res = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect(res.statusCode, res.body).toBe(201);
    const session = res.json();
    expect(session.tenantId).toMatch(/^demo-/);
    expect(typeof session.apiKey).toBe("string");
    expect(Date.parse(session.expiresAt)).toBeGreaterThan(Date.now());
    expect(session.problemId, "the visitor is handed something to look at").toBeTruthy();

    // The minted key reads the CLONE, not the template.
    const h = { "x-api-key": session.apiKey as string };
    const problems = (await app.inject({ method: "GET", url: "/problems", headers: h })).json();
    expect(problems.items).toHaveLength(1);
    expect(problems.items[0].id).toBe(session.problemId);
    const claims = (await app.inject({ method: "GET", url: "/claims?limit=50", headers: h })).json();
    expect(claims.items).toHaveLength(1);
    expect(claims.items[0].statement).toBe("the bound holds for every admissible input");
    // Same content, NEW identity — no id is shared with the template.
    expect(claims.items[0].id).not.toBe(claim.id);
    expect(claims.items[0].problemId).toBe(session.problemId);
  });

  it("two sessions cannot see each other, and neither can touch the template", async () => {
    const { app, template, templateKey, problem } = await seedTemplate("isolation");
    enableDemo(template);
    const a = (await app.inject({ method: "POST", url: "/demo/sessions", payload: {} })).json();
    const b = (await app.inject({ method: "POST", url: "/demo/sessions", payload: {} })).json();
    expect(a.tenantId).not.toBe(b.tenantId);

    const ha = { "x-api-key": a.apiKey as string };
    // A visitor WRITES — that is the point of a real workspace.
    const written = await app.inject({
      method: "POST",
      url: "/problems",
      headers: ha,
      payload: { title: "visitor's own problem", domain: "d", target: "t" },
    });
    expect(written.statusCode, written.body).toBe(201);

    const bList = (await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": b.apiKey as string } })).json();
    expect(bList.items.map((p: { title: string }) => p.title)).not.toContain("visitor's own problem");

    const templateList = (await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": templateKey } })).json();
    expect(templateList.items).toHaveLength(1);
    expect(templateList.items[0].id).toBe(problem.id);
  });

  it("caps concurrent sessions so a kiosk cannot be used to exhaust the platform", async () => {
    const { app, template } = await seedTemplate("cap");
    // The cap counts LIVE sessions platform-wide, and earlier tests in this
    // shared harness left some alive — so establish the baseline from the
    // response rather than assuming an empty platform.
    enableDemo(template, { DEMO_MAX_ACTIVE_SESSIONS: "9999" });
    const first = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect(first.statusCode, first.body).toBe(201);
    process.env.DEMO_MAX_ACTIVE_SESSIONS = String(first.json().activeSessions);
    const overCap = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect([429, 503]).toContain(overCap.statusCode);
  });

  it("the session key stops working once it expires", async () => {
    const { app, template } = await seedTemplate("expiry");
    enableDemo(template, { DEMO_SESSION_TTL_MINUTES: "-1" }); // already past
    const session = (await app.inject({ method: "POST", url: "/demo/sessions", payload: {} })).json();
    const res = await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": session.apiKey as string } });
    expect(res.statusCode).toBe(401);
  });
});

describe("POST /admin/demo/purge — reclaiming expired sessions", () => {
  it("removes expired demo tenants and leaves live ones alone (ops only)", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const { template } = await seedTemplate("purge");
    enableDemo(template, { DEMO_SESSION_TTL_MINUTES: "-1" });
    const dead = (await app.inject({ method: "POST", url: "/demo/sessions", payload: {} })).json();
    process.env.DEMO_SESSION_TTL_MINUTES = "60";
    const live = (await app.inject({ method: "POST", url: "/demo/sessions", payload: {} })).json();

    const ops = { authorization: `Bearer ${await opsJwt(signTestJwt)}` };
    expect((await app.inject({ method: "POST", url: "/admin/demo/purge", payload: {} })).statusCode).toBe(401);
    const purge = await app.inject({ method: "POST", url: "/admin/demo/purge", headers: ops, payload: {} });
    expect(purge.statusCode, purge.body).toBe(200);
    expect(purge.json().purged).toContain(dead.tenantId);
    expect(purge.json().purged).not.toContain(live.tenantId);

    const stillThere = await app.inject({ method: "GET", url: "/problems", headers: { "x-api-key": live.apiKey as string } });
    expect(stillThere.statusCode).toBe(200);
  });
});

describe("demo control-plane edge cases (regression)", () => {
  it("refuses when the configured template tenant does not exist", async () => {
    const { app } = await getRouteHarness();
    process.env.DEMO_MODE = "on";
    process.env.DEMO_TEMPLATE_TENANT = "tenant-that-was-deleted";
    const res = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain("tenant-that-was-deleted");
  });

  it("falls back to safe defaults when TTL / cap env vars are garbage", async () => {
    const { app, template } = await seedTemplate("garbage-env");
    enableDemo(template, { DEMO_SESSION_TTL_MINUTES: "not-a-number", DEMO_MAX_ACTIVE_SESSIONS: "-3" });
    const res = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect(res.statusCode, res.body).toBe(201);
    // 120-minute default, not NaN and not an instantly-dead session.
    expect(Date.parse(res.json().expiresAt)).toBeGreaterThan(Date.now());
  });

  it("purge refuses a non-operator bearer (a tenant admin cannot reclaim the fleet)", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "admin", roles: ["admin"], sub: "not-ops" });
    const res = await app.inject({ method: "POST", url: "/admin/demo/purge", headers: { authorization: `Bearer ${jwt}` }, payload: {} });
    expect(res.statusCode).toBe(403);
  });

  it("cloning a template with NO rows yields a session with a null problemId, not a crash", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const ops = { authorization: `Bearer ${await opsJwt(signTestJwt)}` };
    await app.inject({ method: "POST", url: "/admin/tenants", headers: ops, payload: { id: "tpl-empty", name: "Empty" } });
    enableDemo("tpl-empty");
    const res = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().problemId).toBeNull();
    expect(res.json().rows).toBe(0);
  });
});

describe("what a clone must NOT carry (regression)", () => {
  it("copies workspace content but never event history or integration config", async () => {
    const { app, template, ops } = await seedTemplate("excluded");
    // Give the template an integration config and (implicitly) event history.
    const cfg = await app.inject({
      method: "PUT",
      url: `/admin/tenants/${template}/model-configs/doc_ray`,
      headers: ops,
      payload: { endpointUrl: "https://template-dray.example/mcp", apiKeyEnvVar: "TEMPLATE_SECRET_REF" },
    });
    expect(cfg.statusCode, cfg.body).toBe(200);

    enableDemo(template);
    const session = (await app.inject({ method: "POST", url: "/demo/sessions", payload: {} })).json();
    const { getRouteHarness: _h } = await import("../_helpers/httpHarness.js");
    const { app: app2 } = await getRouteHarness();

    // Workspace content DID travel.
    const claims = (await app2.inject({ method: "GET", url: "/claims?limit=50", headers: { "x-api-key": session.apiKey as string } })).json();
    expect(claims.items.length).toBeGreaterThan(0);

    // Integration config did NOT: a visitor inherits no endpoints or secret refs.
    const configs = await app2.inject({
      method: "GET",
      url: `/admin/tenants/${session.tenantId}/model-configs/doc_ray`,
      headers: ops,
    });
    expect([404, 200]).toContain(configs.statusCode);
    if (configs.statusCode === 200) expect(configs.body).not.toContain("template-dray.example");
  });
});

describe("identity is not workspace content (regression: live 500 at v7.4.0)", () => {
  it("clones a template whose owner is a REGISTERED user without colliding on email", async () => {
    // The first real template had a registered owner; `users` carries
    // tenant_id, so the clone tried to copy the account — and email is
    // globally unique, so Postgres refused the whole session with a 500.
    const { app } = await getRouteHarness();
    const registered = (
      await app.inject({
        method: "POST",
        url: "/auth/register",
        payload: { email: "template-owner@example.test", password: "correct horse battery staple", name: "Owner" },
      })
    ).json();
    const authed = { authorization: `Bearer ${registered.token}` };
    const problem = await app.inject({
      method: "POST",
      url: "/problems",
      headers: authed,
      payload: { title: "owner's seeded case", domain: "d", target: "t" },
    });
    expect(problem.statusCode, problem.body).toBe(201);

    enableDemo(registered.tenantId as string);
    const res = await app.inject({ method: "POST", url: "/demo/sessions", payload: {} });
    expect(res.statusCode, res.body).toBe(201);
    const session = res.json();
    expect(session.problemId).toBeTruthy();

    // The account itself did not travel: logging in still resolves to the
    // ORIGINAL tenant, and there is exactly one account for that email.
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "template-owner@example.test", password: "correct horse battery staple" },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().tenantId).toBe(registered.tenantId);
    expect(login.json().tenantId).not.toBe(session.tenantId);
  });
});
