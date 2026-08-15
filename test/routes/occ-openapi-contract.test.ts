// The served OpenAPI must describe the concurrency contract the code enforces.
// A guard that is enforced but undocumented is not a capability an agent can
// use — it is a surprise it discovers by being refused.
import { describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";

async function doc(): Promise<any> {
  const { app } = await getRouteHarness();
  const res = await app.inject({ method: "GET", url: "/openapi.json" });
  expect(res.statusCode).toBe(200);
  return res.json();
}

const ifMatchOf = (op: any) =>
  (op?.parameters ?? []).find((p: any) => p.name === "If-Match" && p.in === "header");

describe("OpenAPI declares the optimistic-concurrency contract", () => {
  it("PATCH and DELETE on a versioned resource accept If-Match", async () => {
    const paths = (await doc()).paths;
    const item = paths["/problems/{id}"];

    for (const method of ["patch", "delete"]) {
      const param = ifMatchOf(item[method]);
      expect(param, `${method.toUpperCase()} /problems/{id} must declare If-Match`).toBeTruthy();
      expect(param.required).toBe(false); // absent = unconditional, by contract
      expect(param.schema.pattern).toBe('^(?:W/)?"?\\d+"?$');
    }
  });

  it("GET, POST and PATCH advertise the ETag response header", async () => {
    const paths = (await doc()).paths;

    expect(paths["/problems"].post.responses["201"].headers.ETag).toBeTruthy();
    expect(paths["/problems/{id}"].get.responses["200"].headers.ETag).toBeTruthy();
    expect(paths["/problems/{id}"].patch.responses["200"].headers.ETag).toBeTruthy();
  });

  it("conditional writes declare both 409 and 412", async () => {
    const paths = (await doc()).paths;

    for (const method of ["patch", "delete"]) {
      const responses = paths["/problems/{id}"][method].responses;
      expect(responses["409"], `${method} must declare version_conflict`).toBeTruthy();
      expect(responses["409"].description).toContain("version_conflict");
      expect(responses["412"], `${method} must declare precondition_failed`).toBeTruthy();
      expect(responses["412"].description).toContain("precondition_failed");
    }
  });

  it("a resource with no row version advertises no If-Match it cannot honour", async () => {
    // ClaimAuditLog has no version column; the handler 412s If-Match there.
    // Declaring the parameter would invite a request that can only fail.
    const item = (await doc()).paths["/claim-audit-log/{id}"];
    expect(ifMatchOf(item.patch)).toBeUndefined();
    expect(item.get.responses["200"].headers?.ETag).toBeUndefined();
  });

  it("the resolve command carries the same contract as the CRUD surface", async () => {
    const op = (await doc()).paths["/questions/{id}/resolve"].post;

    expect(ifMatchOf(op), "POST /questions/{id}/resolve must declare If-Match").toBeTruthy();
    expect(op.responses["409"]).toBeTruthy();
    expect(op.responses["412"]).toBeTruthy();
    expect(op.responses["200"].headers.ETag).toBeTruthy();
  });
});
