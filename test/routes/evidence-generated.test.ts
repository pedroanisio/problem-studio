// Regression for the T1 evidence gaps:
//   G1 — evidence was modeled as citation-only: workId was required and the
//        substantiation check accepted only a precise textual anchor, so
//        generated evidence (a computation/derivation/enumeration/witness with
//        no source work and no quotable locator) could not be persisted.
//   G2 — evidenceKind was a strict subset of evidenceType: the kinds
//        computation/enumeration/witness existed as E:CMP/E:ENM/E:WIT types but
//        not as kinds, so they were rejected.
//
// These tests exercise the full stack (Zod create schema + the DB-level
// `evidence_anchor_present` CHECK + nullable work_id) via the pg-mem harness.
import { beforeEach, describe, expect, it } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
const iso = "2026-06-04T00:00:00.000Z";

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const problem = (
    await app.inject({ method: "POST", url: "/problems", headers: auth(jwt), payload: { title: "P", domain: "d", target: "t" } })
  ).json();
  return { app, jwt, problemId: problem.id };
}

function genEvidence(problemId: string, overrides: Record<string, unknown> = {}) {
  return {
    problemId,
    claimId: "claim-x",
    supports: true,
    kind: "computation",
    evidenceType: "E:CMP",
    addedByAgentId: "agent-x",
    addedAt: iso,
    note: "ran the book_ramsey toolkit; verified the n=4 witness mechanically",
    ...overrides,
  };
}

describe("evidence — generated (no source work)", () => {
  it("G1: persists computation evidence with only a note (no workId, no anchor)", async () => {
    const { app, jwt, problemId } = await ctx();
    const res = await app.inject({ method: "POST", url: "/evidence", headers: auth(jwt), payload: genEvidence(problemId) });
    expect(res.statusCode, res.body).toBe(201);
    const row = res.json();
    expect(row.workId ?? null).toBeNull();
    expect(row.kind).toBe("computation");
    expect(row.note).toContain("book_ramsey");
  });

  it.each(["computation", "enumeration", "witness"])(
    "G2: accepts the generated-evidence kind %s",
    async (kind) => {
      const { app, jwt, problemId } = await ctx();
      const res = await app.inject({
        method: "POST",
        url: "/evidence",
        headers: auth(jwt),
        payload: genEvidence(problemId, { kind, note: `${kind} evidence` }),
      });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().kind).toBe(kind);
    },
  );

  it("still rejects empty evidence (no note, no anchor, no work) — 422", async () => {
    const { app, jwt, problemId } = await ctx();
    const { note: _drop, ...noNote } = genEvidence(problemId);
    const res = await app.inject({ method: "POST", url: "/evidence", headers: auth(jwt), payload: noNote });
    expect(res.statusCode).toBe(422);
  });

  it("still persists a citation anchored to a work + locator", async () => {
    const { app, jwt, problemId } = await ctx();
    const res = await app.inject({
      method: "POST",
      url: "/evidence",
      headers: auth(jwt),
      payload: genEvidence(problemId, { kind: "citation", evidenceType: "E:REF", workId: "work-1", locator: "Thm 3", note: undefined }),
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().workId).toBe("work-1");
  });
});
