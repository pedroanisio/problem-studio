// M2 regression guard (BEST_PRACTICES_ALIGNMENT.md): the served OpenAPI
// document and the actually-registered Fastify routes must not drift apart.
// openapi.ts is hand-maintained and application modules inject their own
// path entries at registration time; before this test nothing asserted the
// two surfaces stay equal, so a route added without a spec entry (or a spec
// entry whose route was removed) shipped silently. Both directions fail here.
//
// Operational endpoints (docs UIs, probes, metrics, the spec itself) are the
// deliberate exception: they are served, reviewed infrastructure, not part of
// the API contract. Extending INFRA_PREFIXES is a reviewed policy decision.
import { describe, expect, it } from "vitest";
import { createPgMemHarness } from "./_helpers/httpHarness.js";

const INFRA_PREFIXES = ["/openapi.json", "/docs", "/redoc", "/metrics", "/healthz", "/readyz"];
const HTTP_METHODS = ["get", "put", "post", "delete", "patch", "trace"];

function isInfra(url: string): boolean {
  return INFRA_PREFIXES.some((p) => url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}*`));
}

// Fastify registers ":param" segments; OpenAPI uses "{param}".
function toSpecPath(url: string): string {
  return url.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}

async function collectSurfaces() {
  process.env.AUTH_ACCESS_TOKEN_SECRET = "openapi-parity-test-secret";
  delete process.env.JWKS_URI;
  delete process.env.OAUTH_AUDIENCE;
  delete process.env.OIDC_ISSUER_URL;

  const { pool } = createPgMemHarness();
  (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__ = pool;

  const collected: Array<{ method: string | string[]; url: string }> = [];
  const { buildApp } = await import("../src/generated/buildApp.js");
  const app = await buildApp({
    log: false,
    pool,
    onRoute: (r: { method: string | string[]; url: string }) => collected.push({ method: r.method, url: r.url }),
  });
  await app.ready();
  // Import AFTER buildApp: application modules inject their spec entries into
  // the shared openapi object during route registration.
  const { openapi } = await import("../src/generated/openapi.js");

  const registered = new Set<string>();
  for (const r of collected) {
    const methods = Array.isArray(r.method) ? r.method : [r.method];
    for (const m of methods) {
      if (m === "HEAD" || m === "OPTIONS") continue;
      if (isInfra(r.url)) continue;
      registered.add(`${m.toUpperCase()} ${toSpecPath(r.url)}`);
    }
  }

  const specced = new Set<string>();
  for (const [p, item] of Object.entries((openapi.paths ?? {}) as Record<string, Record<string, unknown>>)) {
    for (const m of Object.keys(item)) {
      if (HTTP_METHODS.includes(m)) specced.add(`${m.toUpperCase()} ${p}`);
    }
  }

  await app.close();
  return { registered, specced };
}

describe("openapi <-> router parity (M2)", () => {
  it("every registered route is in the served spec, and vice versa", async () => {
    const { registered, specced } = await collectSurfaces();

    const inRouterNotSpec = [...registered].filter((k) => !specced.has(k)).sort();
    const inSpecNotRouter = [...specced].filter((k) => !registered.has(k)).sort();

    expect(inRouterNotSpec, "routes served but absent from /openapi.json").toEqual([]);
    expect(inSpecNotRouter, "spec operations with no live route behind them").toEqual([]);
  });

  it("guards a non-trivial surface (collector self-check)", async () => {
    const { registered, specced } = await collectSurfaces();
    // If the onRoute collector or the spec import ever silently breaks, the
    // parity assertions above would pass vacuously on empty sets. The API
    // surface is ~270 operations; a floor of 200 catches a broken collector
    // without churning on every added/removed endpoint.
    expect(registered.size).toBeGreaterThan(200);
    expect(specced.size).toBe(registered.size);
  });
});
