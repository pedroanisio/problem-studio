// Covers the path/body id-mismatch guard on the modify/append command handlers
// (CommitSession, ResolveQuestion) — the branch where a client addresses one
// id in the URL but a different id in the body.
import { describe, it, expect } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  return { app, jwt };
}

describe("path/body id-mismatch guard", () => {
  it("CommitSession rejects a body id that contradicts the path id (422)", async () => {
    const { app, jwt } = await ctx("mm-commit");
    const res = await app.inject({
      method: "POST",
      url: "/studios/path-studio/sessions",
      headers: auth(jwt),
      payload: { id: "body-different", studioId: "path-studio", sessionFile: "run.json" },
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().title).toBe("validation_failed");
  });

  it("ResolveQuestion rejects a body id that contradicts the path id (422)", async () => {
    const { app, jwt } = await ctx("mm-resolve");
    const res = await app.inject({
      method: "POST",
      url: "/questions/path-question/resolve",
      headers: auth(jwt),
      payload: { id: "body-different", questionId: "path-question" },
    });
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().title).toBe("validation_failed");
  });
});
