import { beforeEach, describe, expect, it } from "vitest";

import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

async function ctx(sub = "reasoning-branches") {
  const { app, signTestJwt } = await getRouteHarness();
  const jwt = await signTestJwt({ tenant_id: "test-tenant_id", role: "researcher", roles: ["researcher", "admin"], sub });
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, headers: auth(jwt), payload });
  const get = (url: string) => app.inject({ method: "GET", url, headers: auth(jwt) });
  const problem = (await post("/problems", { title: "Reasoning branch problem", domain: "d", target: "t" })).json();
  return { app, jwt, post, get, problem };
}

beforeEach(() => __resetRateLimit());

describe("reasoning route branch behavior", () => {
  it("rejects invalid extraction bodies and persists an empty extraction result", async () => {
    const { post, problem } = await ctx("reasoning-empty");

    const bad = await post(`/problems/${problem.id}/reasoning/extract`, { statement: "" });
    expect(bad.statusCode, bad.body).toBe(422);

    const empty = await post(`/problems/${problem.id}/reasoning/extract`, { statement: "No supported relation marker here." });
    expect(empty.statusCode, empty.body).toBe(201);
    expect(empty.json()).toMatchObject({ items: [], count: 0 });
  });

  it("accepts fact-scoped candidates and materializes the triple onto the fact", async () => {
    const { post, get, problem } = await ctx("reasoning-fact");
    const fact = (
      await post("/facts", {
        problemId: problem.id,
        kind: "given",
        statement: "Mercury is a planet.",
        domainContext: "astronomy",
      })
    ).json();
    const extracted = await post(`/problems/${problem.id}/reasoning/extract`, {
      statement: "Mercury is a planet.",
      sourceTable: "facts",
      sourceId: fact.id,
    });
    expect(extracted.statusCode, extracted.body).toBe(201);
    const candidateId = extracted.json().items[0].id;

    const resolved = await post(`/canonical-triple-candidates/${candidateId}/resolve`, {
      outcome: "accepted",
      reviewedByAgentId: "agent-1",
    });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect(resolved.json().appliedAt).toBeTruthy();
    expect((await get(`/facts/${fact.id}`)).json()).toMatchObject({ subject: "Mercury", predicate: "is_a" });
  });

  it("accepts non-materialized candidates and reports missing source rows", async () => {
    const { post, problem } = await ctx("reasoning-candidate-missing-source");
    const raw = (
      await post("/canonical-triple-candidates", {
        problemId: problem.id,
        sourceTable: "raw_text",
        statement: "Mercury is a planet.",
        subject: "Mercury",
        predicate: "is_a",
        object: "planet",
        confidence: 0.9,
        extractionMethod: "test",
      })
    ).json();
    const rawResolved = await post(`/canonical-triple-candidates/${raw.id}/resolve`, {
      outcome: "accepted",
      reviewedByAgentId: "agent-1",
    });
    expect(rawResolved.statusCode, rawResolved.body).toBe(200);
    expect(rawResolved.json().appliedAt).toBeUndefined(); // unset ⇒ absent (F1)

    for (const sourceTable of ["claims", "facts"]) {
      const missing = (
        await post("/canonical-triple-candidates", {
          problemId: problem.id,
          sourceTable,
          sourceId: "missing-row",
          statement: "Venus is a planet.",
          subject: "Venus",
          predicate: "is_a",
          object: "planet",
          confidence: 0.8,
          extractionMethod: "test",
        })
      ).json();
      const res = await post(`/canonical-triple-candidates/${missing.id}/resolve`, {
        outcome: "accepted",
        reviewedByAgentId: "agent-1",
      });
      expect(res.statusCode, `${sourceTable}: ${res.body}`).toBe(404);
    }
  });

  it("skips duplicate inference persistence on repeated runs", async () => {
    const { post, problem } = await ctx("reasoning-duplicate-infer");
    await post("/ontology-axioms", {
      problemId: problem.id,
      axiomType: "entity_subsumption",
      subject: "Mercury",
      predicate: "subclass_of",
      object: "Planet",
      confidence: 0.9,
      assertedByAgentId: "agent-1",
    });
    await post("/ontology-axioms", {
      problemId: problem.id,
      axiomType: "entity_subsumption",
      subject: "Planet",
      predicate: "subclass_of",
      object: "Body",
      confidence: 0.8,
      assertedByAgentId: "agent-1",
    });

    expect((await post(`/problems/${problem.id}/reasoning/infer`)).json().count).toBeGreaterThan(0);
    const second = await post(`/problems/${problem.id}/reasoning/infer`);
    expect(second.statusCode, second.body).toBe(201);
    expect(second.json().count).toBe(0);
  });

  it("loads entity and property equivalences with omitted confidence", async () => {
    const { post, problem } = await ctx("reasoning-null-confidence");
    const entity = await post("/entity-equivalences", {
      problemId: problem.id,
      entityA: "morningStar",
      entityB: "venus",
      assertedByAgentId: "agent-1",
    });
    expect(entity.statusCode, entity.body).toBe(201);

    const property = await post("/property-equivalences", {
      problemId: problem.id,
      propertyA: "movesWith",
      propertyB: "velocity",
      assertedByAgentId: "agent-1",
    });
    expect(property.statusCode, property.body).toBe(201);

    const inferred = await post(`/problems/${problem.id}/reasoning/infer`);
    expect(inferred.statusCode, inferred.body).toBe(201);
    expect(inferred.json()).toMatchObject({ count: 0, items: [] });
  });

  it("validates inference resolve bodies and propagates accepted inference variants", async () => {
    const { post, get, problem } = await ctx("reasoning-propagation");
    const makeInference = async (inferenceType: string, subject: string, predicate: string, object: string) =>
      (
        await post("/reasoning-inferences", {
          problemId: problem.id,
          inferenceType,
          subject,
          predicate,
          object,
          confidence: 0.75,
          reasoner: "test",
          explanation: `${subject} ${predicate} ${object}`,
          supportingAxiomIds: ["a1"],
        })
      ).json();

    const invalid = await post("/reasoning-inferences/nope/resolve", { outcome: "accepted" });
    expect(invalid.statusCode, invalid.body).toBe(422);

    const entity = await makeInference("entity_equivalence", "light", "same_as", "speedOfLight");
    const entityResolved = await post(`/reasoning-inferences/${entity.id}/resolve`, {
      outcome: "accepted",
      reviewedByAgentId: "agent-1",
    });
    expect(entityResolved.statusCode, entityResolved.body).toBe(200);
    expect(entityResolved.json().propagatedToTable).toBe("entity_equivalences");
    expect((await get("/entity-equivalences?limit=200")).json().items).toContainEqual(
      expect.objectContaining({ entityA: "light", entityB: "speedOfLight" }),
    );

    const property = await makeInference("property_equivalence", "velocity", "equivalent_property", "speed");
    const propertyResolved = await post(`/reasoning-inferences/${property.id}/resolve`, {
      outcome: "accepted",
      reviewedByAgentId: "agent-1",
    });
    expect(propertyResolved.statusCode, propertyResolved.body).toBe(200);
    expect(propertyResolved.json().propagatedToTable).toBe("property_equivalences");

    const shacl = await makeInference("shacl_violation", "claim", "violates", "shape");
    const shaclResolved = await post(`/reasoning-inferences/${shacl.id}/resolve`, {
      outcome: "accepted",
      reviewedByAgentId: "agent-1",
    });
    expect(shaclResolved.statusCode, shaclResolved.body).toBe(200);
    expect(shaclResolved.json().propagatedToTable).toBeUndefined(); // unset ⇒ absent (F1)
    expect(shaclResolved.json().propagatedToId).toBeUndefined(); // unset ⇒ absent (F1)
  });
});
