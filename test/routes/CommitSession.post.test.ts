// SPECFORGE:GENERATED — HTTP route reachability test for CommitSession
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

describe("CommitSession route", () => {
  it("is reachable via app.inject()", async () => {

    const { app, signTestJwt } = await getRouteHarness();
    const __jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher","admin"] });
    const res = await app.inject({
      method: "POST",
      url: "/studios/test-id/sessions",
      headers: { "x-tenant": "tenant-A", "authorization": "Bearer " + __jwt },
      payload: {},
    });
    // Spec error_taxonomy maps validation_failed -> 422 (see src/generated/errors.ts).
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().title).toBe("validation_failed");
  });
});
