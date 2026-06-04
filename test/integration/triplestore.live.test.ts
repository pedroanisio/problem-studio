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
import { describe, it, expect } from "vitest";
import { loadProblemGraph, sparqlQuery } from "../../src/infrastructure/triplestore.js";

const live = process.env.FUSEKI_URL ? describe : describe.skip;

live("Fuseki live round-trip", () => {
  it("loads a problem graph and resolves owl:sameAs* transitively via a property path", async () => {
    const ttl = [
      "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
      "@prefix ap:  <https://example.org/academic-paper/> .",
      "<https://frame.local/entity/light> owl:sameAs <https://frame.local/entity/speedoflight> .",
      "<https://frame.local/entity/speedoflight> owl:sameAs <https://frame.local/entity/lichtgeschwindigkeit> .",
      "<https://frame.local/claim/c1> a ap:Claim ; ap:about <https://frame.local/entity/light> .",
    ].join("\n");
    await loadProblemGraph("live-test", ttl);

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
});
