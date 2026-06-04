// Unit tests for the Fuseki triple-store client (FRAME Phase 1). No live server:
// `fetch` is stubbed and config is injected, so these are deterministic.
import { describe, it, expect } from "vitest";
import {
  isEnabled,
  problemGraphIri,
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

  it("loadProblemGraph / sparqlQuery throw TripleStoreDisabledError when disabled", async () => {
    await expect(loadProblemGraph("p1", "@prefix x: <y> .", cfg({ url: undefined }))).rejects.toBeInstanceOf(TripleStoreDisabledError);
    await expect(sparqlQuery("ASK {}", cfg({ url: undefined }))).rejects.toBeInstanceOf(TripleStoreDisabledError);
  });

  it("problemGraphIri is stable and URL-safe", () => {
    expect(problemGraphIri("p 1")).toBe("https://frame.local/problem/p%201");
  });
});

describe("triplestore requests (stubbed fetch)", () => {
  it("loadProblemGraph PUTs Turtle to the GSP endpoint for the problem's named graph", async () => {
    const calls: any[] = [];
    await loadProblemGraph("p1", "@prefix ap: <x> .", cfg(), stubFetch(calls));
    expect(calls).toHaveLength(1);
    expect(calls[0].init.method).toBe("PUT");
    expect(calls[0].url).toBe("http://fuseki:3030/frame/data?graph=https%3A%2F%2Fframe.local%2Fproblem%2Fp1");
    expect(calls[0].init.headers["content-type"]).toContain("text/turtle");
    expect(calls[0].init.headers.authorization).toMatch(/^Basic /);
    expect(calls[0].init.body).toContain("@prefix ap:");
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
    await expect(sparqlQuery("bad", cfg(), stubFetch(calls, { ok: false, status: 400 }))).rejects.toThrow(/fuseki query failed: 400/);
  });
});
