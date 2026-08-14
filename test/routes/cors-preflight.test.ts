// TDD (red) — field report (2026-08-14, browser Settings page): the CORS
// registration used @fastify/cors DEFAULT methods (GET,HEAD,POST), so any
// browser-origin PUT/PATCH/DELETE — Settings saves (PUT /tenant/model-configs),
// claim PATCHes — failed preflight while curl worked. The published surface
// includes those methods; the preflight must admit what the API serves.
import { describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";

describe("CORS preflight admits the full published method surface", () => {
  it.each(["PUT", "PATCH", "DELETE"])("allows %s", async (method) => {
    const { app } = await getRouteHarness();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/tenant/model-configs/doc_ray",
      headers: {
        origin: "http://studio.example",
        "access-control-request-method": method,
        "access-control-request-headers": "content-type,authorization",
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-methods"], String(res.headers["access-control-allow-methods"])).toContain(method);
  });
});
