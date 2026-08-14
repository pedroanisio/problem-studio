import { describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function routeContext(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  return { app, jwt };
}

describe("command validation envelopes", () => {
  it("returns populated violations for Zod-invalid command writes", async () => {
    const { app, jwt } = await routeContext("cmd-zod-validation");

    const res = await app.inject({
      method: "POST",
      url: "/questions",
      headers: auth(jwt),
      payload: {},
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "validation_failed",
      code: "ER:VAL",
      remediation: { action: "correct_field" },
    });
    expect(res.json().violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "/problemId" }),
        expect.objectContaining({ path: "/question" }),
      ]),
    );
  });

  it("returns a path/body id violation for command id mismatches", async () => {
    const { app, jwt } = await routeContext("cmd-id-mismatch-validation");

    const res = await app.inject({
      method: "POST",
      url: "/questions/path-question/resolve",
      headers: auth(jwt),
      payload: { id: "body-different", questionId: "path-question" },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "validation_failed",
      code: "ER:VAL",
      violations: [
        {
          path: "/id",
          value: "body-different",
          rule: "path-body-id-match",
          expected: "path-question",
        },
      ],
    });
  });
});

describe("CRUD validation envelopes", () => {
  it("returns one violation per domain-law rule failure", async () => {
    const { app, jwt } = await routeContext("crud-domain-validation");
    const headers = auth(jwt);
    const problem = (
      await app.inject({
        method: "POST",
        url: "/problems",
        headers,
        payload: { title: "Validation envelope problem", domain: "d", target: "t" },
      })
    ).json();
    const claim = (
      await app.inject({
        method: "POST",
        url: "/claims",
        headers,
        payload: { problemId: problem.id, agentId: "agent-1", statement: "State mismatch.", domainContext: "dc", kind: "empirical", falsifier: "a concrete counterexample would refute this" },
      })
    ).json();

    const res = await app.inject({
      method: "PATCH",
      url: `/claims/${claim.id}`,
      headers,
      payload: { qualityStatus: "CNJ", confidenceLevel: "high", changedByAgentId: "agent-1" },
    });

    expect(res.statusCode, res.body).toBe(422);
    expect(res.json()).toMatchObject({
      title: "validation_failed",
      code: "ER:VAL",
      violations: [
        {
          path: "/confidenceLevel",
          rule: "confidence-level-derived",
          expected: expect.stringContaining("confidenceLevel"),
        },
      ],
    });
  });
});
