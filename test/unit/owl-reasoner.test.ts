import { describe, expect, it } from "vitest";

import { localOwlReason } from "../../src/infrastructure/owl-reasoner.js";

describe("local OWL-style reasoner", () => {
  it("infers transitive entity subsumption", () => {
    const inferences = localOwlReason([
      {
        id: "a1",
        axiomType: "entity_subsumption",
        subject: "Mercury",
        predicate: "subclass_of",
        object: "Planet",
        confidence: 0.9,
      },
      {
        id: "a2",
        axiomType: "entity_subsumption",
        subject: "Planet",
        predicate: "subclass_of",
        object: "Body",
        confidence: 0.8,
      },
    ]);

    expect(inferences).toContainEqual(
      expect.objectContaining({
        inferenceType: "entity_subsumption",
        subject: "Mercury",
        object: "Body",
        confidence: 0.8,
        supportingAxiomIds: ["a1", "a2"],
      }),
    );
  });

  it("computes closure across longer subsumption chains", () => {
    const inferences = localOwlReason([
      { id: "a1", axiomType: "entity_subsumption", subject: "A", predicate: "subclass_of", object: "B", confidence: 0.9 },
      { id: "a2", axiomType: "entity_subsumption", subject: "B", predicate: "subclass_of", object: "C", confidence: 0.8 },
      { id: "a3", axiomType: "entity_subsumption", subject: "C", predicate: "subclass_of", object: "D", confidence: 0.7 },
    ]);

    expect(inferences).toContainEqual(
      expect.objectContaining({
        inferenceType: "entity_subsumption",
        subject: "A",
        object: "D",
        confidence: 0.7,
        supportingAxiomIds: ["a1", "a2", "a3"],
      }),
    );
  });

  it("turns mutual subsumption into an equivalence inference", () => {
    const inferences = localOwlReason([
      {
        id: "a1",
        axiomType: "property_subsumption",
        subject: "velocity",
        predicate: "subproperty_of",
        object: "speed",
        confidence: 0.7,
      },
      {
        id: "a2",
        axiomType: "property_subsumption",
        subject: "speed",
        predicate: "subproperty_of",
        object: "velocity",
        confidence: 0.9,
      },
    ]);

    expect(inferences).toContainEqual(
      expect.objectContaining({
        inferenceType: "property_equivalence",
        subject: "speed",
        object: "velocity",
        confidence: 0.7,
      }),
    );
  });

  it("propagates domain and range through subproperties", () => {
    const inferences = localOwlReason([
      {
        id: "p1",
        axiomType: "property_subsumption",
        subject: "perihelionPrecession",
        predicate: "subproperty_of",
        object: "orbitalProperty",
        confidence: 0.95,
      },
      {
        id: "d1",
        axiomType: "domain",
        subject: "orbitalProperty",
        predicate: "domain",
        object: "CelestialBody",
        confidence: 0.8,
      },
    ]);

    expect(inferences).toContainEqual(
      expect.objectContaining({
        inferenceType: "domain",
        subject: "perihelionPrecession",
        object: "CelestialBody",
        confidence: 0.8,
      }),
    );
  });
});
