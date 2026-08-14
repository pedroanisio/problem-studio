import { describe, expect, it } from "vitest";

import {
  isOwlReasonerEnabled,
  localOwlReason,
  runOwlReasoner,
} from "../../src/infrastructure/owl-reasoner.js";

describe("OWL reasoner branch behavior", () => {
  it("detects enabled external reasoner config only for non-empty URLs", () => {
    expect(isOwlReasonerEnabled({})).toBe(false);
    expect(isOwlReasonerEnabled({ url: "" })).toBe(false);
    expect(isOwlReasonerEnabled({ url: "http://reasoner" })).toBe(true);
  });

  it("uses the external reasoner and tolerates response bodies without an inference array", async () => {
    const doFetch = async () =>
      ({
        ok: true,
        json: async () => ({ ignored: true }),
      }) as Response;

    await expect(runOwlReasoner([], { url: "http://reasoner" }, doFetch as any)).resolves.toEqual({
      reasoner: "external_owl_reasoner",
      inferences: [],
    });
  });

  it("surfaces external reasoner failures without leaking the response body", async () => {
    const doFetch = async () =>
      ({
        ok: false,
        status: 503,
        text: async () => "offline: upstream stack trace",
      }) as Response;

    // The message becomes the envelope's `detail` and is returned to the caller,
    // so the upstream body must stay off it — it is kept on the instance for logs.
    await expect(runOwlReasoner([], { url: "http://reasoner" }, doFetch as any)).rejects.toThrow(
      "owl_reasoner: request failed (upstream status 503)",
    );
    const err = await runOwlReasoner([], { url: "http://reasoner" }, doFetch as any).catch((e) => e);
    expect(err.message).not.toContain("upstream stack trace");
  });

  it("covers default confidence, known-equivalence suppression, and entity-equivalence output", () => {
    const inferences = localOwlReason([
      { id: "a1", axiomType: "entity_subsumption", subject: "A", predicate: "subclass_of", object: "B", confidence: null },
      { id: "a1r", axiomType: "entity_subsumption", subject: "B", predicate: "subclass_of", object: "A", confidence: 0.6 },
      { id: "a2", axiomType: "entity_subsumption", subject: "B", predicate: "subclass_of", object: "C", confidence: Number.NaN },
      { id: "a3", axiomType: "entity_subsumption", subject: "C", predicate: "subclass_of", object: "A", confidence: 0.5 },
      { id: "eq-known", axiomType: "entity_equivalence", subject: "A", predicate: "same_as", object: "C", confidence: 0.7 },
    ]);

    expect(inferences).toContainEqual(
      expect.objectContaining({
        inferenceType: "entity_subsumption",
        subject: "A",
        object: "C",
        confidence: 1,
      }),
    );
    expect(inferences).toContainEqual(
      expect.objectContaining({
        inferenceType: "entity_equivalence",
        subject: "A",
        object: "B",
        predicate: "same_as",
      }),
    );
    expect(inferences).not.toContainEqual(
      expect.objectContaining({ inferenceType: "entity_equivalence", subject: "A", object: "C" }),
    );
  });

  it("propagates range once and skips already-known constraints", () => {
    const inferences = localOwlReason([
      { id: "p1", axiomType: "property_subsumption", subject: "specific", predicate: "subproperty_of", object: "general", confidence: 0.9 },
      { id: "r1", axiomType: "range", subject: "general", predicate: "range", object: "Number", confidence: 0.8 },
      { id: "known", axiomType: "domain", subject: "specific", predicate: "domain", object: "Thing", confidence: 0.8 },
      { id: "d1", axiomType: "domain", subject: "general", predicate: "domain", object: "Thing", confidence: 0.8 },
    ]);

    expect(inferences).toContainEqual(
      expect.objectContaining({
        inferenceType: "range",
        subject: "specific",
        object: "Number",
      }),
    );
    expect(inferences).not.toContainEqual(
      expect.objectContaining({
        inferenceType: "domain",
        subject: "specific",
        object: "Thing",
      }),
    );
  });
});
