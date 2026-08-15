// TDD (red) — S1: optimistic concurrency on the uniform CRUD surface.
//
// Before this suite, src/generated/middleware/concurrency.ts had ZERO call
// sites: readIfMatch / ensureMatch / writeETag were dead code, and the generic
// PATCH bumped `version` unconditionally. Two agents patching one row produced
// two 200s and one silently lost write — with the version column still
// incrementing, so the audit trail looked intact.
//
// RFC 7232: If-Match absent -> unconditional (legitimate); If-Match malformed
// -> 412; If-Match stale -> 409 version_conflict (the spec-declared class).
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({
    tenant_id: "test-tenant_id",
    role: "researcher",
    roles: ["researcher", "admin"],
    sub,
  });
  const headers = { authorization: `Bearer ${jwt}` };
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers, payload });
  const get = (url: string, extra: Record<string, string> = {}) =>
    app.inject({ method: "GET", url, headers: { ...headers, ...extra } });
  const patch = (url: string, payload?: unknown, extra: Record<string, string> = {}) =>
    app.inject({ method: "PATCH", url, headers: { ...headers, ...extra }, payload });
  const del = (url: string, extra: Record<string, string> = {}) =>
    app.inject({ method: "DELETE", url, headers: { ...headers, ...extra } });

  const problem = async (title: string) =>
    (await post("/problems", { title, domain: "occ", target: "t" })).json();

  return { post, get, patch, del, problem };
}

describe("S1 — optimistic concurrency on the CRUD surface", () => {
  describe("ETag emission", () => {
    it("GET emits an ETag carrying the row version", async () => {
      const { get, problem } = await ctx("etag-get");
      const row = await problem("etag on get");

      const res = await get(`/problems/${row.id}`);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.headers.etag).toBe(`"${row.version}"`);
    });

    it("POST emits an ETag for the created row", async () => {
      const { post } = await ctx("etag-post");
      const res = await post("/problems", { title: "etag on create", domain: "occ", target: "t" });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.headers.etag).toBe(`"${res.json().version}"`);
    });

    it("PATCH emits the ETag of the NEW version, not the one that was matched", async () => {
      const { patch, problem } = await ctx("etag-patch");
      const row = await problem("etag after patch");

      const res = await patch(`/problems/${row.id}`, { target: "moved" }, { "if-match": `"${row.version}"` });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().version).toBe(row.version + 1);
      expect(res.headers.etag).toBe(`"${row.version + 1}"`);
    });
  });

  describe("If-Match enforcement on PATCH", () => {
    it("a matching If-Match succeeds", async () => {
      const { patch, problem } = await ctx("match-ok");
      const row = await problem("matching if-match");

      const res = await patch(`/problems/${row.id}`, { target: "next" }, { "if-match": `"${row.version}"` });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().target).toBe("next");
    });

    it("a weak ETag (W/\"n\") is accepted — RFC 7232 §3.1", async () => {
      const { patch, problem } = await ctx("match-weak");
      const row = await problem("weak etag");

      const res = await patch(`/problems/${row.id}`, { target: "weak" }, { "if-match": `W/"${row.version}"` });
      expect(res.statusCode, res.body).toBe(200);
    });

    it("a bare integer ETag is accepted", async () => {
      const { patch, problem } = await ctx("match-bare");
      const row = await problem("bare etag");

      const res = await patch(`/problems/${row.id}`, { target: "bare" }, { "if-match": String(row.version) });
      expect(res.statusCode, res.body).toBe(200);
    });

    it("a stale If-Match is refused with 409 version_conflict", async () => {
      const { patch, problem } = await ctx("match-stale");
      const row = await problem("stale if-match");

      const res = await patch(
        `/problems/${row.id}`,
        { target: "should not apply" },
        { "if-match": `"${row.version + 7}"` },
      );
      expect(res.statusCode, res.body).toBe(409);
      const body = res.json();
      expect(body.title).toBe("version_conflict");
      expect(body.code).toBe("ER:VER");
      expect(body.retryable).toBe(true);
      expect(body.remediation.action).toBe("reread_retry");
    });

    it("a refused PATCH does not mutate the row", async () => {
      const { get, patch, problem } = await ctx("stale-no-write");
      const row = await problem("untouched by refusal");

      await patch(`/problems/${row.id}`, { target: "must not persist" }, { "if-match": `"${row.version + 7}"` });

      const after = (await get(`/problems/${row.id}`)).json();
      expect(after.target).toBe("t");
      expect(after.version).toBe(row.version);
    });

    it("a malformed If-Match is refused with 412 precondition_failed", async () => {
      const { patch, problem } = await ctx("match-malformed");
      const row = await problem("malformed if-match");

      const res = await patch(`/problems/${row.id}`, { target: "x" }, { "if-match": "not-an-etag" });
      expect(res.statusCode, res.body).toBe(412);
      const body = res.json();
      expect(body.title).toBe("precondition_failed");
      expect(body.code).toBe("ER:PRE");
      expect(body.retryable).toBe(false);
    });

    it("an absent If-Match remains a legitimate unconditional update", async () => {
      const { patch, problem } = await ctx("match-absent");
      const row = await problem("no if-match");

      const res = await patch(`/problems/${row.id}`, { target: "unconditional" });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().target).toBe("unconditional");
    });
  });

  describe("the lost-update race this step exists to close", () => {
    it("two writers holding the same ETag produce one 200 and one 409", async () => {
      const { get, patch, problem } = await ctx("lost-update");
      const row = await problem("contended row");
      const etag = { "if-match": `"${row.version}"` };

      const first = await patch(`/problems/${row.id}`, { target: "writer-A" }, etag);
      const second = await patch(`/problems/${row.id}`, { target: "writer-B" }, etag);

      const codes = [first.statusCode, second.statusCode].sort();
      expect(codes, `${first.body} | ${second.body}`).toEqual([200, 409]);

      // The surviving write is A's; B's was refused, not silently merged.
      const after = (await get(`/problems/${row.id}`)).json();
      expect(after.target).toBe("writer-A");
      expect(after.version).toBe(row.version + 1);
    });

    it("re-reading the ETag lets the loser retry successfully", async () => {
      const { get, patch, problem } = await ctx("retry-after-conflict");
      const row = await problem("retry path");

      await patch(`/problems/${row.id}`, { target: "first" }, { "if-match": `"${row.version}"` });
      const conflict = await patch(`/problems/${row.id}`, { target: "second" }, { "if-match": `"${row.version}"` });
      expect(conflict.statusCode).toBe(409);

      const fresh = await get(`/problems/${row.id}`);
      const retry = await patch(
        `/problems/${row.id}`,
        { target: "second" },
        { "if-match": String(fresh.headers.etag) },
      );
      expect(retry.statusCode, retry.body).toBe(200);
      expect(retry.json().target).toBe("second");
    });
  });

  describe("If-Match enforcement on DELETE", () => {
    it("a stale If-Match refuses the delete and the row survives", async () => {
      const { get, del, problem } = await ctx("delete-stale");
      const row = await problem("delete guarded");

      const res = await del(`/problems/${row.id}`, { "if-match": `"${row.version + 7}"` });
      expect(res.statusCode, res.body).toBe(409);
      expect((await get(`/problems/${row.id}`)).statusCode).toBe(200);
    });

    it("a matching If-Match deletes", async () => {
      const { get, del, problem } = await ctx("delete-ok");
      const row = await problem("delete allowed");

      const res = await del(`/problems/${row.id}`, { "if-match": `"${row.version}"` });
      expect(res.statusCode, res.body).toBe(204);
      expect((await get(`/problems/${row.id}`)).statusCode).toBe(404);
    });

    it("a malformed If-Match refuses the delete with 412", async () => {
      const { del, problem } = await ctx("delete-malformed");
      const row = await problem("delete malformed");

      const res = await del(`/problems/${row.id}`, { "if-match": "garbage" });
      expect(res.statusCode, res.body).toBe(412);
    });
  });

  describe("the version column is server-owned", () => {
    it("a body-supplied version is refused, never silently discarded", async () => {
      const { patch, problem } = await ctx("body-version");
      const row = await problem("body version");

      const res = await patch(`/problems/${row.id}`, { target: "x", version: 99 });
      expect(res.statusCode, res.body).toBe(422);
      expect(res.json().title).toBe("validation_failed");
    });
  });
});
