// SPECFORGE:GENERATED — HTTP route reachability test for ContestClaim
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

describe("ContestClaim route", () => {
  it("is reachable via app.inject()", async () => {

    const { app, signTestJwt } = await getRouteHarness();
    const __jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher","admin"] });
    const res = await app.inject({
      method: "POST",
      url: "/claims/test-id/contest",
      headers: { "x-tenant": "tenant-A", "authorization": "Bearer " + __jwt },
      payload: {},
    });
    expect(res.statusCode, res.body).not.toBe(404);
  });
});
