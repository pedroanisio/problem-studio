// GET /frame/vocabulary is the mechanized FRAME contract: code taxonomies read
// live from the enforced schema enums, prose served verbatim from the canonical
// docs. These tests are the *drift guard* that makes "won't drift" real:
//   - the served enums must equal the live pgEnums (no hand-maintained copy);
//   - every value of a documented FRAME enum must appear in the canonical docs
//     (add an enum value without documenting it → this fails, not silent drift).
import { describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import * as schema from "../../src/generated/db/schema.js";

async function get() {
  const { app } = await getRouteHarness();
  const res = await app.inject({ method: "GET", url: "/frame/vocabulary" });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

describe("GET /frame/vocabulary", () => {
  it("is public (no auth) and serves enums + the canonical docs", async () => {
    const body = await get();
    expect(body.enums.evidence_type).toContain("E:CMP");
    expect(body.enums.frontier_status).toContain("FR:DED");
    expect(typeof body.documents.vocabulary).toBe("string");
    expect(body.documents.vocabulary).toContain("FRAME vocabulary");
    expect(body.documents.method).toContain("FRAME Method");
  });

  it("reads taxonomies LIVE from the schema (cannot drift from enforcement)", async () => {
    const body = await get();
    // exactly the pgEnum the API validates against — same array, same order.
    expect(body.enums.evidence_type).toEqual([...schema.evidenceType.enumValues]);
    expect(body.enums.work_kind).toEqual([...schema.workKind.enumValues]);
    expect(body.enums.agent_type).toEqual([...schema.agentType.enumValues]);
  });

  it("DRIFT GUARD: every documented FRAME enum value is defined in the canonical docs", async () => {
    const body = await get();
    const docs = `${body.documents.vocabulary ?? ""}\n${body.documents.method ?? ""}`;
    const documented = [
      "evidence_type",
      "quality_status",
      "lifecycle_phase",
      "frontier_status",
      "problem_verdict",
      "gate_code",
      "clause_status",
      "clause_type",
    ];
    for (const name of documented) {
      const values = body.enums[name] as string[] | undefined;
      expect(values, `${name} not served`).toBeDefined();
      for (const v of values!) {
        expect(docs.includes(v), `${name} value "${v}" is not documented in the canonical FRAME docs`).toBe(true);
      }
    }
  });
});
