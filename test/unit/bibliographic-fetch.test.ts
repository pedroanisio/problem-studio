// Unit tests for the FRAME Phase 4 bibliographic fetchers (stubbed fetch).
import { describe, it, expect } from "vitest";
import { fetchArxiv, fetchPubmed, type BibFetchConfig } from "../../src/infrastructure/bibliographic-fetch.js";
import { resolveFeed } from "../../src/application/import/routes.js";

const cfg: BibFetchConfig = { arxivUrl: "http://arxiv.test/api/query", pubmedUrl: "http://pubmed.test/esummary" };

function stub(captured: any[], text = "BODY", ok = true) {
  return (async (url: any, init: any) => {
    captured.push({ url: String(url), init });
    return { ok, status: ok ? 200 : 503, text: async () => text } as Response;
  }) as typeof fetch;
}

describe("fetchArxiv", () => {
  it("builds the search query URL (clamped max_results) and returns the raw body", async () => {
    const calls: any[] = [];
    const body = await fetchArxiv("constancy of light", 5, cfg, stub(calls, "<feed/>"));
    expect(body).toBe("<feed/>");
    expect(calls[0].url).toBe("http://arxiv.test/api/query?search_query=constancy%20of%20light&max_results=5");
    expect(calls[0].init.method).toBe("GET");
  });
  it("throws on a non-ok response", async () => {
    await expect(fetchArxiv("x", 10, cfg, stub([], "", false))).rejects.toThrow(/arxiv: fetch failed \(upstream status 503\)/);
  });
});

describe("fetchPubmed", () => {
  it("builds the esummary URL with comma-joined ids and JSON retmode", async () => {
    const calls: any[] = [];
    await fetchPubmed(["38000001", " 38000002 ", ""], cfg, stub(calls, "{}"));
    expect(calls[0].url).toBe("http://pubmed.test/esummary?db=pubmed&retmode=json&id=38000001%2C38000002");
  });
});

describe("bibFetchConfig env overrides", () => {
  it("uses ARXIV_API_URL / PUBMED_API_URL when set, else the public defaults", async () => {
    const { bibFetchConfig } = await import("../../src/infrastructure/bibliographic-fetch.js");
    const save = { a: process.env.ARXIV_API_URL, p: process.env.PUBMED_API_URL };
    try {
      process.env.ARXIV_API_URL = "http://arxiv.internal/q";
      process.env.PUBMED_API_URL = "http://pubmed.internal/es";
      const set = bibFetchConfig();
      expect(set.arxivUrl).toBe("http://arxiv.internal/q");
      expect(set.pubmedUrl).toBe("http://pubmed.internal/es");
      delete process.env.ARXIV_API_URL;
      delete process.env.PUBMED_API_URL;
      const def = bibFetchConfig();
      expect(def.arxivUrl).toContain("export.arxiv.org");
      expect(def.pubmedUrl).toContain("eutils.ncbi.nlm.nih.gov");
    } finally {
      if (save.a === undefined) delete process.env.ARXIV_API_URL; else process.env.ARXIV_API_URL = save.a;
      if (save.p === undefined) delete process.env.PUBMED_API_URL; else process.env.PUBMED_API_URL = save.p;
    }
  });
});

describe("resolveFeed (import source resolution)", () => {
  const okFetch = (text: string) => (async () => ({ ok: true, status: 200, text: async () => text }) as Response) as typeof fetch;
  it("returns rawFeed verbatim without fetching", async () => {
    expect(await resolveFeed({ source: "arxiv", rawFeed: "<feed/>" } as any, okFetch("UNUSED"))).toBe("<feed/>");
  });
  it("fetches arxiv when a query is given", async () => {
    expect(await resolveFeed({ source: "arxiv", query: "light" } as any, okFetch("<arxiv/>"))).toBe("<arxiv/>");
  });
  it("fetches pubmed when ids are given", async () => {
    expect(await resolveFeed({ source: "pubmed", ids: ["1"] } as any, okFetch("{}"))).toBe("{}");
  });
  it("throws when arxiv has neither query nor rawFeed", async () => {
    await expect(resolveFeed({ source: "arxiv" } as any, okFetch(""))).rejects.toThrow(/arxiv import needs/);
  });
  it("throws when pubmed has neither ids nor rawFeed", async () => {
    await expect(resolveFeed({ source: "pubmed" } as any, okFetch(""))).rejects.toThrow(/pubmed import needs/);
  });
});
