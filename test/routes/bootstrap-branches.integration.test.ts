import { describe, expect, it } from "vitest";
import { newDb } from "pg-mem";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

describe("generated app bootstrap branch behavior", () => {
  it("supports disabled logging, onRoute hooks, redoc HTML, and problem+json 404", async () => {
    __resetRateLimit();
    const previousJwks = process.env.JWKS_URI;
    delete process.env.JWKS_URI;

    // Hermeticity: /readyz runs a live `SELECT 1`, and `db.ts` resolves its pool
    // ONCE at module-load from `globalThis.__SPECFORGE_POOL__ ?? new Pool(<real
    // DATABASE_URL>)`. Without injection this test's DB probe hits a real
    // Postgres, so it passes or fails on external availability/load (a flake,
    // and a hard failure in any DB-less CI worker). Inject an in-memory pg-mem
    // pool via the global hook BEFORE importing buildApp (so db.ts captures it),
    // then import buildApp dynamically — mirroring the HTTP harness. `SELECT 1`
    // now runs deterministically against pg-mem.
    const { Pool } = newDb().adapters.createPg();
    const memPool = new Pool();
    const g = globalThis as { __SPECFORGE_POOL__?: unknown };
    const prevPool = g.__SPECFORGE_POOL__;
    g.__SPECFORGE_POOL__ = memPool;
    const { buildApp } = await import("../../src/generated/buildApp.js");

    const routes: string[] = [];
    const app = await buildApp({
      log: false,
      onRoute: (route) => routes.push(`${route.method} ${route.url}`),
    });
    try {
      const redoc = await app.inject({ method: "GET", url: "/redoc" });
      expect(redoc.statusCode, redoc.body).toBe(200);
      expect(redoc.headers["content-type"]).toContain("text/html");
      expect(redoc.body).toContain("<redoc");
      expect(routes).toContain("GET /redoc");

      const missing = await app.inject({ method: "GET", url: "/definitely-not-a-route" });
      expect(missing.statusCode, missing.body).toBe(404);
      expect(missing.headers["content-type"]).toContain("application/problem+json");
      expect(missing.json()).toMatchObject({ title: "not_found", detail: "GET /definitely-not-a-route not found" });

      const ready = await app.inject({ method: "GET", url: "/readyz" });
      expect(ready.statusCode, ready.body).toBe(200);
      expect(ready.json()).toMatchObject({ ok: true, checks: { database: "ok" } });

      process.env.JWKS_URI = "http://127.0.0.1:1/.well-known/jwks.json";
      const jwksFail = await app.inject({ method: "GET", url: "/readyz" });
      expect(jwksFail.statusCode, jwksFail.body).toBe(503);
      expect(jwksFail.json()).toMatchObject({ ok: false, checks: { database: "ok", jwks: "fail" } });
    } finally {
      await app.close();
      if (previousJwks === undefined) delete process.env.JWKS_URI;
      else process.env.JWKS_URI = previousJwks;
      if (prevPool === undefined) delete g.__SPECFORGE_POOL__;
      else g.__SPECFORGE_POOL__ = prevPool;
    }
  });
});
