// SPECFORGE:GENERATED — HTTP route reachability test for ListClaimsForProblem
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

describe("ListClaimsForProblem route", () => {
  it("is reachable via app.inject()", async () => {

    const { app, signTestJwt } = await getRouteHarness();
    const __jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "viewer", roles: ["viewer","researcher","admin"] });
    const res = await app.inject({
      method: "GET",
      url: "/problems/test-problemId/claims",
      headers: { "x-tenant": "tenant-A", "authorization": "Bearer " + __jwt },
    });
    expect(res.statusCode, res.body).not.toBe(404);
  });
});
