// LIVE integration test for the Fuseki triple-store client (FRAME Phase 1).
// Skipped unless FUSEKI_URL is set — so the normal (SQL-only) suite stays
// deterministic. Run against a real container:
//
//   docker run -d --name frame-fuseki -p 3030:3030 \
//     -e ADMIN_PASSWORD=admin -e FUSEKI_DATASET_1=frame stain/jena-fuseki
//   FUSEKI_URL=http://localhost:3030 FUSEKI_PASSWORD=admin FUSEKI_DATASET=frame \
//     npx vitest run test/integration/triplestore.live.test.ts
//
// It proves the two things the SQL-native design relies on: (1) the RDF mirror
// loads via the Graph Store Protocol, and (2) transitive equivalence closure
// (owl:sameAs*) is answerable by SPARQL property paths — no OWL reasoner needed.
import { describe, it, expect, beforeEach } from "vitest";
import { loadProblemGraph, sparqlQuery } from "../../src/infrastructure/triplestore.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";

beforeEach(() => __resetRateLimit());
const live = process.env.FUSEKI_URL ? describe : describe.skip;
const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

live("Fuseki live round-trip", () => {
  it("loads a problem graph and resolves owl:sameAs* transitively via a property path", async () => {
    const ttl = [
      "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
      "@prefix ap:  <https://example.org/academic-paper/> .",
      "<https://frame.local/entity/light> owl:sameAs <https://frame.local/entity/speedoflight> .",
      "<https://frame.local/entity/speedoflight> owl:sameAs <https://frame.local/entity/lichtgeschwindigkeit> .",
      "<https://frame.local/claim/c1> a ap:Claim ; ap:about <https://frame.local/entity/light> .",
    ].join("\n");
    await loadProblemGraph("test-tenant_id", "live-test", ttl);

    // transitive closure: light ≡ speedoflight ≡ lichtgeschwindigkeit
    // The mirror loads one named graph per problem, so the closure query scopes
    // to that graph (GRAPH ?g) rather than the default graph.
    const res = await sparqlQuery(
      `PREFIX owl: <http://www.w3.org/2002/07/owl#>
       SELECT ?e WHERE {
         GRAPH ?g { <https://frame.local/entity/light> (owl:sameAs|^owl:sameAs)* ?e . }
       }`,
    );
    const found = res.results.bindings.map((b) => b.e.value);
    expect(found).toContain("https://frame.local/entity/lichtgeschwindigkeit");
  });

  it("full HTTP round-trip: create → POST /sync → curated RDF query finds the claim", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
    const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });

    const p = (await post("/problems", { title: "Relativity", domain: "physics", target: "t" })).json();
    await post("/claims", { problemId: p.id, agentId: "agent-1", statement: "Light is constant.", domainContext: "physics", kind: "postulate", falsifier: "a concrete counterexample would refute this", confidenceLevel: "high", subject: "light", predicate: "velocity" });

    const synced = await post(`/problems/${p.id}/sync`);
    expect(synced.statusCode, synced.body).toBe(200);
    expect(synced.json().synced).toBe(true);
    expect(synced.json().graph).toContain("/tenant/test-tenant_id/problem/");

    const q = await post(`/problems/${p.id}/rdf/query`, { query: "claims" });
    expect(q.statusCode, q.body).toBe(200);
    expect(q.json().results.results.bindings.length).toBeGreaterThanOrEqual(1);
  });

  it("SHACL validate: a complete-triple claim conforms; a half-triple claim violates", async () => {
    const { app, signTestJwt } = await getRouteHarness();
    const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"] });
    const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
    const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });

    // clean problem: a claim with a full subject·predicate triple → conforms
    const p1 = (await post("/problems", { title: "Clean", domain: "d", target: "t" })).json();
    await post("/claims", { problemId: p1.id, agentId: "a1", statement: "Full triple.", domainContext: "d", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "low", subject: "s", predicate: "p" });
    const v1 = await get(`/problems/${p1.id}/validate`);
    expect(v1.statusCode, v1.body).toBe(200);
    expect(v1.json().conforms).toBe(true);

    // half-triple: subject but no predicate → ClaimAboutRequiresProperty violation
    const p2 = (await post("/problems", { title: "Half", domain: "d", target: "t" })).json();
    await post("/claims", { problemId: p2.id, agentId: "a1", statement: "Half triple.", domainContext: "d", kind: "empirical", falsifier: "a concrete counterexample would refute this", confidenceLevel: "low", subject: "s" });
    const v2 = await get(`/problems/${p2.id}/validate`);
    expect(v2.statusCode, v2.body).toBe(200);
    expect(v2.json().conforms).toBe(false);
    expect(v2.json().violations.map((x: { shape: string }) => x.shape)).toContain("ClaimAboutRequiresProperty");
  });
});
