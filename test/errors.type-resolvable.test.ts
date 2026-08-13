// D1 regression tests (BEST_PRACTICES_ALIGNMENT.md): RFC 9457 intends the
// problem `type` to be a stable URI reference under a namespace the producer
// controls. The envelope previously emitted "https://errors.example/<class>"
// — the reserved documentation domain, resolvable by nobody. The contract is
// now: registry classes emit the path-absolute reference "/errors/<class>"
// (RFC 3986 §4.2: resolves against the request's own origin on any
// deployment host), and GET /errors/:error_class serves the registry row the
// reference points at, making every emitted type actually dereferenceable.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getRouteHarness } from "./_helpers/httpHarness.js";

describe("resolvable error type URIs (D1)", () => {
  it("emits the path-absolute /errors/<class> reference as the problem type", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/no/such/route" });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.title).toBe("not_found");
    expect(body.code).toBe("ER:NFD");
    expect(body.type).toBe("/errors/not_found");
  });

  it("serves the registry row at GET /errors/:error_class as public reference data", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/errors/not_found" });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      errorClass: "not_found",
      code: "ER:NFD",
      status: 404,
      retryable: false,
    });
    expect(body.remediation).toBeDefined();
  });

  it("serves every registry class it emits (no dangling type reference)", async () => {
    const { app } = await getRouteHarness();
    const { ERROR_REGISTRY } = await import("../src/generated/errors.js");
    for (const errorClass of Object.keys(ERROR_REGISTRY)) {
      const res = await app.inject({ method: "GET", url: `/errors/${errorClass}` });
      expect(res.statusCode, `GET /errors/${errorClass}`).toBe(200);
      expect(res.json().errorClass).toBe(errorClass);
    }
  });

  it("404s with a problem envelope for an unknown error class", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/errors/definitely_not_a_class" });
    expect(res.statusCode).toBe(404);
    expect(res.json().type).toBe("/errors/not_found");
  });

  it("REGRESSION: the emission site references no reserved example domain", () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), "src/generated/problem.ts"), "utf8");
    expect(src).not.toContain("errors.example");
  });
});
