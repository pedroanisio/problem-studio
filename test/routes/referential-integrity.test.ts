import { describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function researcherJwt() {
  const { signTestJwt } = await getRouteHarness();
  return signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher"], sub: "ref-test" });
}

describe("referential integrity gate", () => {
  it("rejects a dangling STRICT reference with the canonical ER:REF envelope", async () => {
    const { app } = await getRouteHarness();
    const jwt = await researcherJwt();

    const res = await app.inject({
      method: "POST",
      url: "/evidence",
      headers: auth(jwt),
      payload: {
        problemId: "test-id",
        claimId: "missing-claim",
        supports: true,
        kind: "citation",
        addedByAgentId: "test-id",
        addedAt: new Date("2026-01-01T00:00:00.000Z").toISOString(),
        note: "generated evidence note",
      },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "reference_not_found",
      code: "ER:REF",
      retryable: false,
      law: "reference-policy:STRICT",
      violations: [{ path: "/claimId", value: "missing-claim", expected: "claims", policy: "STRICT" }],
      remediation: { action: "create_referent", resource: "claims", businessKey: "missing-claim", then: "retry" },
    });
  });

  it("rejects a command write with a dangling command reference as ER:REF", async () => {
    const { app } = await getRouteHarness();
    const jwt = await researcherJwt();

    const res = await app.inject({
      method: "POST",
      url: "/studios/missing-studio/sessions",
      headers: auth(jwt),
      payload: {
        studioId: "missing-studio",
        sessionFile: "sessions/missing.md",
      },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "reference_not_found",
      code: "ER:REF",
      violations: [{ path: "/studioId", value: "missing-studio", expected: "studios", policy: "STRICT" }],
      remediation: { action: "create_referent", resource: "studios", businessKey: "missing-studio", then: "retry" },
    });
  });
});
