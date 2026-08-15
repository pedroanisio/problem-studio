// TDD (red) — S2: ResolveQuestion must use the shared If-Match helper.
//
// The handler parsed If-Match inline:
//
//   const expected = Number(raw.replace(/^W\//, "").replace(/"/g, "").trim());
//   if (Number.isInteger(expected) && expected !== question.version) throw ...
//
// Number("not-an-etag") is NaN, Number.isInteger(NaN) is false, so a MALFORMED
// header fell straight through the guard and the write proceeded unchecked.
// That is the exact bypass readIfMatch was written to close (RFC 7232 §3.1
// requires 412), and it is why one divergent parser is one too many.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());

async function ctx(sub: string) {
  const { app, signTestJwt, pool } = await getRouteHarness();
  const jwt = await signTestJwt({
    tenant_id: "test-tenant_id",
    role: "researcher",
    roles: ["researcher", "admin"],
    sub,
  });
  const headers = { authorization: `Bearer ${jwt}` };

  // Seed a question directly: POST /questions is a command surface with its own
  // required shape, and this suite is about the resolve handler's concurrency
  // guard, not about question creation.
  const id = `q-occ-${sub}`;
  const now = new Date();
  await pool.query(
    'INSERT INTO "questions" ("id","tenant_id","problemId","question","priority","status","createdAt","updatedAt","version")' +
      " VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [id, "test-tenant_id", "test-id", `question ${sub}`, "high", "open", now, now, 3],
  );

  const resolve = (extra: Record<string, string> = {}) =>
    app.inject({
      method: "POST",
      url: `/questions/${id}/resolve`,
      headers: { ...headers, ...extra },
      payload: { questionId: id },
    });

  const read = async () =>
    (await pool.query('SELECT "status","version" FROM "questions" WHERE id = $1', [id])).rows[0];

  return { resolve, read, id, version: 3 };
}

describe("S2 — ResolveQuestion routes If-Match through the shared helper", () => {
  it("a matching If-Match resolves the question", async () => {
    const { resolve, read, version } = await ctx("match");

    const res = await resolve({ "if-match": `"${version}"` });
    expect(res.statusCode, res.body).toBe(200);
    expect((await read()).status).toBe("resolved");
  });

  it("a stale If-Match is refused with 409 version_conflict", async () => {
    const { resolve, read, version } = await ctx("stale");

    const res = await resolve({ "if-match": `"${version + 5}"` });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().code).toBe("ER:VER");
    expect((await read()).status).toBe("open");
  });

  it("a MALFORMED If-Match is refused with 412 — the bypass this step closes", async () => {
    const { resolve, read } = await ctx("malformed");

    const res = await resolve({ "if-match": "not-an-etag" });
    expect(res.statusCode, res.body).toBe(412);
    expect(res.json().code).toBe("ER:PRE");
    // The write must not have happened: before the fix, NaN slipped the guard
    // and the question resolved anyway.
    expect((await read()).status).toBe("open");
  });

  it("a weak ETag is accepted", async () => {
    const { resolve, version } = await ctx("weak");

    const res = await resolve({ "if-match": `W/"${version}"` });
    expect(res.statusCode, res.body).toBe(200);
  });

  it("an absent If-Match remains an unconditional resolve", async () => {
    const { resolve, read } = await ctx("absent");

    const res = await resolve();
    expect(res.statusCode, res.body).toBe(200);
    expect((await read()).status).toBe("resolved");
  });

  it("the response carries the new version as an ETag", async () => {
    const { resolve, version } = await ctx("etag");

    const res = await resolve({ "if-match": `"${version}"` });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers.etag).toBe(`"${version + 1}"`);
  });
});
