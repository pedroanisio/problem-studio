// Unit tests for the Fuseki triple-store client (FRAME Phase 1). No live server:
// `fetch` is stubbed and config is injected, so these are deterministic.
import { describe, it, expect } from "vitest";
import {
  isEnabled,
  problemClaimsQuery,
  problemGraphIri,
  deleteProblemGraph,
  deleteProblemGraphs,
  queryProblemClaims,
  loadProblemGraph,
  sparqlQuery,
  TripleStoreDisabledError,
  type TripleStoreConfig,
} from "../../src/infrastructure/triplestore.js";

const cfg = (over: Partial<TripleStoreConfig> = {}): TripleStoreConfig => ({
  url: "http://fuseki:3030",
  dataset: "frame",
  user: "admin",
  password: "secret",
  ...over,
});

function stubFetch(captured: any[], response: Partial<Response> = {}) {
  return (async (url: any, init: any) => {
    captured.push({ url: String(url), init });
    return {
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: async () => (response as any).body ?? { head: { vars: [] }, results: { bindings: [] } },
      text: async () => "",
    } as unknown as Response;
  }) as typeof fetch;
}

describe("triplestore config gating", () => {
  it("isEnabled is false when url is empty/undefined", () => {
    expect(isEnabled(cfg({ url: undefined }))).toBe(false);
    expect(isEnabled(cfg({ url: "" }))).toBe(false);
    expect(isEnabled(cfg())).toBe(true);
  });

  it("loadProblemGraph / deleteProblemGraph / sparqlQuery throw TripleStoreDisabledError when disabled", async () => {
    await expect(loadProblemGraph("tenant-a", "p1", "@prefix x: <y> .", cfg({ url: undefined }))).rejects.toBeInstanceOf(TripleStoreDisabledError);
    await expect(deleteProblemGraph("tenant-a", "p1", cfg({ url: undefined }))).rejects.toBeInstanceOf(TripleStoreDisabledError);
    await expect(sparqlQuery("ASK {}", cfg({ url: undefined }))).rejects.toBeInstanceOf(TripleStoreDisabledError);
    await expect(queryProblemClaims("tenant-a", "p1", cfg({ url: undefined }))).rejects.toBeInstanceOf(TripleStoreDisabledError);
  });

  it("deleteProblemGraphs records explicit skipped evidence when disabled", async () => {
    await expect(deleteProblemGraphs("tenant-a", ["p1"], cfg({ url: undefined }))).resolves.toEqual({
      configured: false,
      skipped: true,
      attempted: 0,
      deleted: 0,
      failed: 0,
      problemGraphCount: 1,
    });
  });

  it("problemGraphIri is stable, URL-safe, and tenant-scoped", () => {
    expect(problemGraphIri("tenant A", "p 1")).toBe("https://frame.local/tenant/tenant%20A/problem/p%201");
  });
});

describe("triplestore requests (stubbed fetch)", () => {
  it("loadProblemGraph PUTs Turtle to the GSP endpoint for the problem's named graph", async () => {
    const calls: any[] = [];
    await loadProblemGraph("tenant-a", "p1", "@prefix ap: <x> .", cfg(), stubFetch(calls));
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("PUT");
    expect(calls[0].url).toBe("http://fuseki:3030/frame/data?graph=https%3A%2F%2Fframe.local%2Ftenant%2Ftenant-a%2Fproblem%2Fp1");
    expect(calls[0].init.headers["content-type"]).toContain("text/turtle");
    expect(calls[0].init.headers.authorization).toMatch(/^Basic /);
    expect(calls[0].init.body).toContain("@prefix ap:");
  });

  it("deleteProblemGraph DELETEs the problem's named graph through the GSP endpoint", async () => {
    const calls: any[] = [];
    await deleteProblemGraph("tenant-a", "p1", cfg(), stubFetch(calls));
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("DELETE");
    expect(calls[0].url).toBe("http://fuseki:3030/frame/data?graph=https%3A%2F%2Fframe.local%2Ftenant%2Ftenant-a%2Fproblem%2Fp1");
    expect(calls[0].init.headers.authorization).toMatch(/^Basic /);
  });

  it("deleteProblemGraphs records attempted/deleted evidence for each tenant graph", async () => {
    const calls: any[] = [];
    await expect(deleteProblemGraphs("tenant-a", ["p1", "p2"], cfg(), stubFetch(calls))).resolves.toEqual({
      configured: true,
      skipped: false,
      attempted: 2,
      deleted: 2,
      failed: 0,
      problemGraphCount: 2,
    });
    expect(calls.map((call) => call.init.method)).toEqual(["DELETE", "DELETE"]);
  });

  it("queryProblemClaims POSTs a hard-coded tenant/problem-scoped query", async () => {
    const calls: any[] = [];
    const res = await queryProblemClaims("tenant-a", "p1", cfg(), stubFetch(calls, { body: { head: { vars: ["claim", "statement"] }, results: { bindings: [] } } } as any));
    expect(calls[0].url).toBe("http://fuseki:3030/frame/query");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.body).toBe(problemClaimsQuery("tenant-a", "p1"));
    expect(calls[0].init.body).toContain("GRAPH <https://frame.local/tenant/tenant-a/problem/p1>");
    expect(calls[0].init.body).toContain("?claim a ap:Claim");
    expect(res.head.vars).toEqual(["claim", "statement"]);
  });

  it("sparqlQuery POSTs the query and parses SPARQL-results JSON", async () => {
    const calls: any[] = [];
    const res = await sparqlQuery("SELECT * WHERE { ?s ?p ?o }", cfg(), stubFetch(calls, { body: { head: { vars: ["s"] }, results: { bindings: [{ s: { type: "uri", value: "x" } }] } } } as any));
    expect(calls[0].url).toBe("http://fuseki:3030/frame/query");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers["content-type"]).toBe("application/sparql-query");
    expect(calls[0].init.headers.accept).toBe("application/sparql-results+json");
    expect(res.results.bindings[0].s.value).toBe("x");
  });

  it("omits the auth header when no password is set", async () => {
    const calls: any[] = [];
    await sparqlQuery("ASK {}", cfg({ password: "" }), stubFetch(calls));
    expect(calls[0].init.headers.authorization).toBeUndefined();
  });

  it("throws on a non-ok response", async () => {
    const calls: any[] = [];
    await expect(sparqlQuery("bad", cfg(), stubFetch(calls, { ok: false, status: 400 }))).rejects.toThrow(/fuseki: query failed \(upstream status 400\)/);
    await expect(deleteProblemGraph("tenant-a", "p1", cfg(), stubFetch(calls, { ok: false, status: 500 }))).rejects.toThrow(
      /fuseki: graph delete failed \(upstream status 500\)/,
    );
  });
});
