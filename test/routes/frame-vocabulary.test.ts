// GET /frame/vocabulary is the mechanized FRAME contract: code taxonomies read
// live from the enforced schema enums, prose served verbatim from the canonical
// docs. These tests are the *drift guard* that makes "won't drift" real:
//   - the served enums must equal the live pgEnums (no hand-maintained copy);
//   - every value of a documented FRAME enum must appear in the canonical docs
//     (add an enum value without documenting it → this fails, not silent drift).
import { describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import * as schema from "../../src/generated/db/schema.js";
import { liveCodeFamilies } from "../../src/application/frame/vocabulary.js";
import { eventCatalog } from "../../src/application/events.js";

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
      "any_operator",
      "assignment_status",
      "breakthrough_operator",
      "classification_label",
      "decomposition_rule",
      "generative_operator",
      "mbc_condition",
      "nq_code",
      "structural_operator",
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

/** Set of every pgEnum name exported by the schema (the same detection the
 *  endpoint uses) — the mechanization's expected surface. */
function schemaEnumNames(): Set<string> {
  const names = new Set<string>();
  for (const v of Object.values(schema as Record<string, unknown>)) {
    const e = v as { enumName?: unknown; enumValues?: unknown };
    if (typeof e?.enumName === "string" && Array.isArray(e?.enumValues)) names.add(e.enumName);
  }
  return names;
}

describe("GET /frame/vocabulary — regression", () => {
  it("returns 200 without any authorization header (it must stay public)", async () => {
    const { app } = await getRouteHarness();
    const res = await app.inject({ method: "GET", url: "/frame/vocabulary" }); // no headers
    expect(res.statusCode).toBe(200);
  });

  it("exposes EVERY schema pgEnum — a newly added enum is served automatically", async () => {
    const body = await get();
    const expected = new Set([...schemaEnumNames(), ...Object.keys(liveCodeFamilies())]);
    expect(new Set(Object.keys(body.enums))).toEqual(expected);
    expect(expected.size).toBeGreaterThan(30);
  });

  it("each served enum equals its live pgEnum exactly (no transcribed copy)", async () => {
    const body = await get();
    for (const v of Object.values(schema as Record<string, unknown>)) {
      const e = v as { enumName?: unknown; enumValues?: unknown };
      if (typeof e?.enumName === "string" && Array.isArray(e?.enumValues)) {
        expect(body.enums[e.enumName], e.enumName as string).toEqual([...(e.enumValues as string[])]);
      }
    }
  });

  it("serves runtime FRAME code families that are enforced outside pgEnum columns", async () => {
    const body = await get();
    for (const [name, values] of Object.entries(liveCodeFamilies())) {
      expect(body.enums[name], name).toEqual(values);
    }
  });

  it("declares its source of truth and the required response shape", async () => {
    const body = await get();
    expect(body.frame?.name).toBe("FRAME");
    expect(body.sourceOfTruth.enums).toContain("schema.ts");
    expect(body.sourceOfTruth.enums).toContain("frame-core.ts");
    expect(body.sourceOfTruth.vocabulary).toBe("static/refs/human-readable/frame-vocabulary.md");
    expect(body.sourceOfTruth.method).toBe("static/refs/human-readable/frame-method.md");
    expect(body.documents).toHaveProperty("vocabulary");
    expect(body.documents).toHaveProperty("method");
  });

  it("serves enum names in deterministic (sorted) order", async () => {
    const keys = Object.keys((await get()).enums);
    expect(keys).toEqual([...keys].sort((a, b) => a.localeCompare(b)));
  });

  it("is injected into the served OpenAPI document", async () => {
    const { app } = await getRouteHarness();
    const spec = (await app.inject({ method: "GET", url: "/openapi.json" })).json();
    expect(spec.paths["/frame/vocabulary"]?.get?.operationId).toBe("GetFrameVocabulary");
  });

  // Locks the API-gap fixes (Work.kind / evidence taxonomy / VRF evidence) through
  // the canonical endpoint: re-narrowing any of these enums fails here, not just
  // in the zod tests.
  it("reflects the closed API-gap enum values", async () => {
    const body = await get();
    expect(body.enums.work_kind).toEqual(expect.arrayContaining(["synthesis", "web", "source-note"]));
    expect(body.enums.evidence_kind).toEqual(expect.arrayContaining(["computation", "enumeration", "witness"]));
    expect(body.enums.evidence_type).toEqual(expect.arrayContaining(["E:DRV", "E:WIT"]));
  });

  // Doc-hygiene 2026-08-13 rec #3: the outbox event catalog is served next to
  // the enums with the same no-drift-by-construction property — the endpoint
  // reads the SAME module the drift test (test/unit/event-catalog.test.ts)
  // verifies against the actual enqueueEvent call sites.
  it("serves the mechanized outbox event catalog", async () => {
    const body = await get();
    expect(body.events).toEqual(eventCatalog());
    expect(body.events.WatchTriggered).toMatch(/watch/i);
    expect(body.events.ClaimTransitioned).toMatch(/transition/i);
    expect(body.events.ProblemVerdictChanged).toMatch(/verdict/i);
    expect(body.events.ClaimCreated).toBeTruthy();
    expect(body.sourceOfTruth.events).toContain("events.ts");
  });
});
