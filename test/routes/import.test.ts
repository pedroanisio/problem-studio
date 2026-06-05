// Integration test for FRAME Phase 4 bulk import (rawFeed path — no network).
import { describe, it, expect, beforeEach } from "vitest";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx() {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
  const post = (url: string, payload: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });
  const newProblem = async () => (await post("/problems", { title: "P", domain: "d", target: "t" })).json();
  return { post, get, newProblem };
}

const ARXIV_FEED = `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry><id>http://arxiv.org/abs/2401.00001v1</id><published>2024-01-02T00:00:00Z</published>
    <title>Relativity Revisited</title><author><name>A. Einstein</name></author>
    <arxiv:doi>10.1/relativity</arxiv:doi></entry>
  <entry><id>http://arxiv.org/abs/2402.00002v1</id><published>2024-02-01T00:00:00Z</published>
    <title>Quantum Foam</title><author><name>J. Wheeler</name></author></entry>
</feed>`;

const PUBMED_JSON = JSON.stringify({
  result: { uids: ["38000001"], "38000001": { uid: "38000001", title: "A Trial.", authors: [{ name: "Doe J" }], pubdate: "2023", articleids: [{ idtype: "doi", value: "10.2/trial" }], fulljournalname: "J Med" } },
});

describe("POST /problems/:id/bibliography/import", () => {
  it("imports arXiv works and is idempotent on re-import", async () => {
    const { post, get, newProblem } = await ctx();
    const p = await newProblem();

    const res = await post(`/problems/${p.id}/bibliography/import`, { source: "arxiv", rawFeed: ARXIV_FEED });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().parsed).toBe(2);
    expect(res.json().importedCount).toBe(2);
    const workId = res.json().imported[0].id;

    // PALS: read the imported work back rather than trusting the reply.
    const w = await get(`/works/${workId}`);
    expect(w.statusCode, w.body).toBe(200);
    expect(w.json().externalId).toBe("arxiv:2401.00001");
    expect(w.json().kind).toBe("preprint");
    expect(w.json().authority).toBe("arxiv");

    // re-import the same feed → all skipped (idempotent on external_id)
    const again = await post(`/problems/${p.id}/bibliography/import`, { source: "arxiv", rawFeed: ARXIV_FEED });
    expect(again.json().importedCount).toBe(0);
    expect(again.json().skippedCount).toBe(2);
  });

  it("imports a PubMed esummary feed", async () => {
    const { post, newProblem } = await ctx();
    const p = await newProblem();
    const res = await post(`/problems/${p.id}/bibliography/import`, { source: "pubmed", rawFeed: PUBMED_JSON });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().importedCount).toBe(1);
    expect(res.json().imported[0].externalId).toBe("pubmed:38000001");
  });

  it("rejects arxiv import with neither query nor rawFeed (422)", async () => {
    const { post, newProblem } = await ctx();
    const p = await newProblem();
    expect((await post(`/problems/${p.id}/bibliography/import`, { source: "arxiv" })).statusCode).toBe(422);
  });

  it("returns 404 for an unknown problem", async () => {
    const { post } = await ctx();
    expect((await post("/problems/nope/bibliography/import", { source: "arxiv", rawFeed: ARXIV_FEED })).statusCode).toBe(404);
  });
});
