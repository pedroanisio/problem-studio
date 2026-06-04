// SPECFORGE:GENERATED — HTTP route reachability test for GetProblem
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

describe("GetProblem route", () => {
  it("is reachable via app.inject()", async () => {

    const { app, signTestJwt } = await getRouteHarness();
    const __jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "viewer", roles: ["viewer","researcher","admin"] });
    const res = await app.inject({
      method: "GET",
      url: "/problems/test-id",
      headers: { "x-tenant": "tenant-A", "authorization": "Bearer " + __jwt },
    });
    expect(res.statusCode, res.body).not.toBe(404);
  });
});
