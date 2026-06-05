import { describe, expect, it } from "vitest";

import {
  buildOwlReasonerService,
  type OwlReasonerAdapter,
} from "../../src/external-services/owl-reasoner-service.js";

describe("external OWL reasoner wrapper service", () => {
  it("serves the backend reasoner contract over HTTP", async () => {
    const app = await buildOwlReasonerService();

    const res = await app.inject({
      method: "POST",
      url: "/reason",
      payload: {
        axioms: [
          { id: "a1", axiomType: "entity_subsumption", subject: "Mercury", predicate: "subclass_of", object: "Planet" },
          { id: "a2", axiomType: "entity_subsumption", subject: "Planet", predicate: "subclass_of", object: "Body" },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      inferences: [
        expect.objectContaining({
          inferenceType: "entity_subsumption",
          subject: "Mercury",
          predicate: "subclass_of",
          object: "Body",
          confidence: 1,
          explanation: expect.any(String),
          supportingAxiomIds: ["a1", "a2"],
        }),
      ],
    });
  });

  it("validates axiom count before calling the reasoner adapter", async () => {
    let calls = 0;
    const adapter: OwlReasonerAdapter = async () => {
      calls += 1;
      return [];
    };
    const app = await buildOwlReasonerService({ adapter, maxAxioms: 1 });

    const res = await app.inject({
      method: "POST",
      url: "/reason",
      payload: {
        axioms: [
          { id: "a1", axiomType: "entity_subsumption", subject: "A", predicate: "subclass_of", object: "B" },
          { id: "a2", axiomType: "entity_subsumption", subject: "B", predicate: "subclass_of", object: "C" },
        ],
      },
    });

    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ error: "too_many_axioms" });
    expect(calls).toBe(0);
  });

  it("filters invalid adapter inferences and caps output size", async () => {
    const adapter: OwlReasonerAdapter = async () => [
      {
        inferenceType: "entity_subsumption",
        subject: "Mercury",
        predicate: "subclass_of",
        object: "Body",
        confidence: 0.8,
        explanation: "external proof",
        supportingAxiomIds: ["a1", "a2"],
      },
      {
        inferenceType: "bad",
        subject: "x",
        predicate: "x",
        object: "x",
        confidence: 0.4,
        explanation: "invalid",
        supportingAxiomIds: [],
      },
    ];
    const app = await buildOwlReasonerService({ adapter, maxInferences: 1 });

    const res = await app.inject({
      method: "POST",
      url: "/",
      payload: { axioms: [{ id: "a1", axiomType: "entity_subsumption", subject: "Mercury", predicate: "subclass_of", object: "Body" }] },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      inferences: [
        {
          inferenceType: "entity_subsumption",
          subject: "Mercury",
          predicate: "subclass_of",
          object: "Body",
          confidence: 0.8,
          explanation: "external proof",
          supportingAxiomIds: ["a1", "a2"],
        },
      ],
    });
  });
});
