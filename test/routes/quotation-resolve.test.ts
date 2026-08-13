// Resolvable evidence (ADR-0005): a Quotation may carry a structured
// sourceLocator pointing into doc-ray (documentId + sentence ordinals) or
// scrapper (captureId). POST /quotations/:id/resolve fetches the cited span
// from the source system, checks that the quotation body occurs in it, and
// records the outcome as a GT-4 GateRecord (the reference gate, tool-checked
// per the Verification Law) plus resolution fields on the quotation itself.
// An unreachable source records NOTHING — no gate record without a tool call.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { eventsOutbox } from "../../src/generated/db/schema.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });
const iso = "2026-01-01T00:00:00.000Z";

beforeEach(() => __resetRateLimit());
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.DOC_RAY_URL;
  delete process.env.SCRAPPER_URL;
});

const SPAN = "The determinant bound follows from Hadamard's inequality applied row-wise.";

function stubDocRay(spanText = SPAN) {
  const calls: Array<{ url: string; body: any }> = [];
  vi.stubGlobal("fetch", async (url: any, init?: any) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(
      JSON.stringify({
        data: {
          document: {
            sentences: [
              { ordinal: 41, text: spanText.slice(0, 30), charStart: 100, charEnd: 130 },
              { ordinal: 42, text: spanText.slice(30), charStart: 131, charEnd: 175 },
            ],
          },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  return calls;
}

function stubScrapper(text = SPAN) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: any) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ url: "https://example.org/a", text_content: text, format: "text" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  return calls;
}

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const headers = auth(jwt);
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers });
  const problem = (await post("/problems", { title: `resolve ${sub}`, domain: "d", target: "t" })).json();
  const work = (
    await post("/works", { kind: "journal-article", title: "On Hadamard bounds", peerReview: "peer-reviewed" })
  ).json();
  const quotation = async (body: Record<string, unknown>) =>
    (
      await post("/quotations", {
        problemId: problem.id,
        workId: work.id,
        locator: "p. 12",
        body: SPAN.slice(4, 60), // a proper substring of the span
        bodyLanguage: "en",
        ...body,
      })
    ).json();
  return { app, post, get, problem, work, quotation };
}

async function outboxEvents(name: string): Promise<Array<Record<string, any>>> {
  const { currentDb } = await import("../../src/generated/db.js");
  const rows = await (currentDb().select().from(eventsOutbox) as any).where(eq(eventsOutbox.eventName, name));
  return rows as Array<Record<string, any>>;
}

describe("quotation sourceLocator validation", () => {
  it("accepts a doc-ray locator and a scrapper locator; rejects an unknown system", async () => {
    const { quotation, post, problem, work } = await ctx("validate");
    const q1 = await quotation({
      sourceLocator: { system: "doc-ray", documentId: "d0c-1", ordinalStart: 41, ordinalEnd: 42 },
    });
    expect(q1.id, JSON.stringify(q1)).toBeTruthy();
    const q2 = await quotation({ sourceLocator: { system: "scrapper", captureId: "77" } });
    expect(q2.id, JSON.stringify(q2)).toBeTruthy();
    const bad = await post("/quotations", {
      problemId: problem.id,
      workId: work.id,
      locator: "x",
      body: "b",
      bodyLanguage: "en",
      sourceLocator: { system: "wikipedia", pageId: "1" },
    });
    expect(bad.statusCode, bad.body).toBe(422);
  });

  it("rejects an inverted ordinal range and server-set resolution fields on write", async () => {
    const { post, problem, work } = await ctx("ranges");
    const inverted = await post("/quotations", {
      problemId: problem.id,
      workId: work.id,
      locator: "x",
      body: "b",
      bodyLanguage: "en",
      sourceLocator: { system: "doc-ray", documentId: "d", ordinalStart: 5, ordinalEnd: 2 },
    });
    expect(inverted.statusCode, inverted.body).toBe(422);
    const sneaky = await post("/quotations", {
      problemId: problem.id,
      workId: work.id,
      locator: "x",
      body: "b",
      bodyLanguage: "en",
      resolvedMatch: true,
    });
    // resolution fields are server-derived: writing one is rejected, never silently dropped
    expect(sneaky.statusCode, sneaky.body).toBe(422);
  });
});

describe("POST /quotations/:id/resolve", () => {
  it("doc-ray match: 200 {match:true}, GT-4 gate record minted, quotation stamped", async () => {
    process.env.DOC_RAY_URL = "http://doc-ray.local";
    const { post, get, quotation, problem } = await ctx("dr-match");
    const q = await quotation({
      sourceLocator: { system: "doc-ray", documentId: "d0c-1", ordinalStart: 41, ordinalEnd: 42 },
    });
    const calls = stubDocRay();

    const res = await post(`/quotations/${q.id}/resolve`);
    expect(res.statusCode, res.body).toBe(200);
    const out = res.json();
    expect(out.match).toBe(true);
    expect(out.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(out.gateRecordId).toBeTruthy();

    // the GraphQL request hit the configured host with the ordinal slice
    expect(calls[0].url).toContain("http://doc-ray.local");
    expect(JSON.stringify(calls[0].body)).toContain("d0c-1");

    const gate = (await get(`/gate-records/${out.gateRecordId}`)).json();
    expect(gate.gate).toBe("GT-4");
    expect(gate.problemId).toBe(problem.id);
    expect(gate.result).toContain("match");
    expect(gate.producesEvidence).toBe("E:REF");

    const stamped = (await get(`/quotations/${q.id}`)).json();
    expect(stamped.resolvedMatch).toBe(true);
    expect(stamped.resolvedDigest).toBe(out.digest);
    expect(stamped.resolvedAt).toBeTruthy();

    const events = await outboxEvents("QuotationResolved");
    expect(events.length).toBeGreaterThan(0);
  });

  it("doc-ray mismatch: 200 {match:false}, gate record records the mismatch honestly", async () => {
    process.env.DOC_RAY_URL = "http://doc-ray.local";
    const { post, get, quotation } = await ctx("dr-miss");
    const q = await quotation({
      body: "Entirely different words that the source never said.",
      sourceLocator: { system: "doc-ray", documentId: "d0c-1", ordinalStart: 41, ordinalEnd: 42 },
    });
    stubDocRay();
    const res = await post(`/quotations/${q.id}/resolve`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().match).toBe(false);
    const gate = (await get(`/gate-records/${res.json().gateRecordId}`)).json();
    expect(gate.result).toContain("mismatch");
    const stamped = (await get(`/quotations/${q.id}`)).json();
    expect(stamped.resolvedMatch).toBe(false);
  });

  it("scrapper match via /api/text-content?content_id=…", async () => {
    process.env.SCRAPPER_URL = "http://scrapper.local";
    const { post, quotation } = await ctx("sc-match");
    const q = await quotation({ sourceLocator: { system: "scrapper", captureId: "cap-77" } });
    const calls = stubScrapper();
    const res = await post(`/quotations/${q.id}/resolve`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().match).toBe(true);
    expect(calls[0]).toContain("http://scrapper.local/api/text-content");
    expect(calls[0]).toContain("content_id=cap-77");
  });

  it("whitespace differences do not defeat the match", async () => {
    process.env.SCRAPPER_URL = "http://scrapper.local";
    const { post, quotation } = await ctx("ws");
    const q = await quotation({
      body: "determinant   bound follows\n from Hadamard's",
      sourceLocator: { system: "scrapper", captureId: "cap-1" },
    });
    stubScrapper();
    const res = await post(`/quotations/${q.id}/resolve`);
    expect(res.json().match).toBe(true);
  });

  it("422 when the quotation has no sourceLocator; 404 for an unknown quotation", async () => {
    const { post, quotation } = await ctx("no-loc");
    const q = await quotation({});
    const res = await post(`/quotations/${q.id}/resolve`);
    expect(res.statusCode, res.body).toBe(422);
    const missing = await post(`/quotations/does-not-exist/resolve`);
    expect(missing.statusCode, missing.body).toBe(404);
  });

  it("unreachable source: 502-class error, NO gate record, quotation untouched", async () => {
    process.env.DOC_RAY_URL = "http://doc-ray.local";
    const { post, get, quotation } = await ctx("down");
    const q = await quotation({
      sourceLocator: { system: "doc-ray", documentId: "d0c-1", ordinalStart: 1, ordinalEnd: 1 },
    });
    vi.stubGlobal("fetch", async () => {
      throw new Error("ECONNREFUSED");
    });
    const res = await post(`/quotations/${q.id}/resolve`);
    expect(res.statusCode, res.body).toBeGreaterThanOrEqual(500);
    const stamped = (await get(`/quotations/${q.id}`)).json();
    expect(stamped.resolvedAt ?? null).toBeNull();
  });

  it("unconfigured system: explicit error naming the missing env hook", async () => {
    const { post, quotation } = await ctx("no-env");
    const q = await quotation({ sourceLocator: { system: "scrapper", captureId: "1" } });
    const res = await post(`/quotations/${q.id}/resolve`);
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(res.body).toContain("SCRAPPER_URL");
  });
});
