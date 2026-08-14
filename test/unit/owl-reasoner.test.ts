import { afterEach, describe, expect, it } from "vitest";

import {
  ExternalReasoningServiceError,
  localOwlReason,
  resetOwlReasonerCircuitBreakerForTests,
  runOwlReasoner,
} from "../../src/infrastructure/owl-reasoner.js";
import { metrics } from "../../src/generated/middleware/observability.js";

describe("local OWL-style reasoner", () => {
  afterEach(() => {
    resetOwlReasonerCircuitBreakerForTests();
    metrics.__reset();
  });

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

  it("suppresses duplicate inferences reachable by multiple proof paths", () => {
    const inferences = localOwlReason([
      { id: "a1", axiomType: "entity_subsumption", subject: "A", predicate: "subclass_of", object: "B", confidence: 0.9 },
      { id: "a2", axiomType: "entity_subsumption", subject: "A", predicate: "subclass_of", object: "C", confidence: 0.9 },
      { id: "a3", axiomType: "entity_subsumption", subject: "B", predicate: "subclass_of", object: "D", confidence: 0.8 },
      { id: "a4", axiomType: "entity_subsumption", subject: "C", predicate: "subclass_of", object: "D", confidence: 0.7 },
    ]);

    expect(inferences.filter((i) => i.subject === "A" && i.object === "D")).toHaveLength(1);
  });

  it("fails closed with a typed error when the external reasoner fails without opt-in fallback", async () => {
    const fakeFetch = async () =>
      ({
        ok: false,
        status: 503,
        text: async () => "offline",
      }) as Response;

    await expect(runOwlReasoner([], { url: "http://reasoner.local" }, fakeFetch as typeof fetch)).rejects.toMatchObject({
      service: "owl_reasoner",
      fallbackUsed: false,
    });
    expect(metrics.counter("reasoning_external_requests_total", "").get({ service: "owl_reasoner", outcome: "failure" })).toBe(1);
  });

  it("records external reasoner success metrics and output count", async () => {
    const fakeFetch = async () =>
      ({
        ok: true,
        json: async () => ({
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
        }),
      }) as Response;

    const result = await runOwlReasoner([], { url: "http://reasoner.local" }, fakeFetch as typeof fetch);

    expect(result.reasoner).toBe("external_owl_reasoner");
    expect(result.inferences).toHaveLength(1);
    expect(metrics.counter("reasoning_external_requests_total", "").get({ service: "owl_reasoner", outcome: "success" })).toBe(1);
    expect(metrics.counter("reasoning_external_outputs_total", "").get({ service: "owl_reasoner", output: "inference" })).toBe(1);
  });

  it("uses an explicitly labeled local fallback when opted in", async () => {
    const fakeFetch = async () =>
      ({
        ok: false,
        status: 503,
        text: async () => "offline",
      }) as Response;
    const axioms = [
      { id: "a1", axiomType: "entity_subsumption" as const, subject: "Mercury", predicate: "subclass_of", object: "Planet" },
      { id: "a2", axiomType: "entity_subsumption" as const, subject: "Planet", predicate: "subclass_of", object: "Body" },
    ];

    const result = await runOwlReasoner(axioms, { url: "http://reasoner.local" }, fakeFetch as typeof fetch, {
      allowLocalFallback: true,
    });

    expect(result.reasoner).toBe("external_owl_reasoner_fallback_local_owl_fragment_v1");
    expect(result.externalFailure).toMatchObject({
      service: "owl_reasoner",
      fallbackUsed: true,
    });
    expect(result.inferences).toContainEqual(expect.objectContaining({ subject: "Mercury", object: "Body" }));
  });

  it("bounds hung external reasoner calls with a timeout", async () => {
    const fakeFetch = async (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });

    await expect(runOwlReasoner([], { url: "http://reasoner.local" }, fakeFetch as typeof fetch, { timeoutMs: 1 })).rejects.toBeInstanceOf(
      ExternalReasoningServiceError,
    );
  });

  it("normalizes non-Error transport failures into typed failures", async () => {
    const fakeFetch = async () => {
      throw "network down";
    };

    await expect(runOwlReasoner([], { url: "http://reasoner.local" }, fakeFetch as typeof fetch)).rejects.toMatchObject({
      service: "owl_reasoner",
      message: "network down",
      fallbackUsed: false,
    });
  });

  it("short-circuits external reasoner calls while the circuit breaker is open", async () => {
    let calls = 0;
    let now = 1_000;
    const fakeFetch = async () => {
      calls += 1;
      return {
        ok: false,
        status: 503,
        text: async () => "offline",
      } as Response;
    };
    const options = {
      circuitBreaker: {
        failureThreshold: 1,
        resetAfterMs: 10_000,
        nowMs: () => now,
      },
    };

    await expect(runOwlReasoner([], { url: "http://reasoner.local" }, fakeFetch as typeof fetch, options)).rejects.toMatchObject({
      service: "owl_reasoner",
    });
    await expect(runOwlReasoner([], { url: "http://reasoner.local" }, fakeFetch as typeof fetch, options)).rejects.toMatchObject({
      service: "owl_reasoner",
      message: "owl_reasoner: circuit open",
    });

    expect(calls).toBe(1);

    now += 10_001;
    await expect(runOwlReasoner([], { url: "http://reasoner.local" }, fakeFetch as typeof fetch, options)).rejects.toMatchObject({
      service: "owl_reasoner",
    });
    expect(calls).toBe(2);
  });

  it("bounds external reasoner axiom count before calling the provider", async () => {
    let calls = 0;
    const fakeFetch = async () => {
      calls += 1;
      throw new Error("should not call provider");
    };
    const axioms = [
      { id: "a1", axiomType: "entity_subsumption" as const, subject: "Mercury", predicate: "subclass_of", object: "Planet" },
      { id: "a2", axiomType: "entity_subsumption" as const, subject: "Planet", predicate: "subclass_of", object: "Body" },
    ];

    await expect(
      runOwlReasoner(axioms, { url: "http://reasoner.local" }, fakeFetch as typeof fetch, {
        maxAxioms: 1,
      }),
    ).rejects.toMatchObject({
      // Oversized input is the caller's mistake: ER:VAL, not a service failure.
      name: "ExternalInputRejectedError",
      service: "owl_reasoner",
      path: "/axioms",
      rule: "max-axioms",
      message: "axiom count exceeds the OWL reasoner limit of 1",
    });

    const fallback = await runOwlReasoner(axioms, { url: "http://reasoner.local" }, fakeFetch as typeof fetch, {
      allowLocalFallback: true,
      maxAxioms: 1,
    });

    expect(calls).toBe(0);
    expect(metrics.counter("reasoning_external_requests_total", "").get({ service: "owl_reasoner", outcome: "input_rejected" })).toBe(2);
    expect(fallback.reasoner).toBe("external_owl_reasoner_fallback_local_owl_fragment_v1");
    expect(fallback.externalFailure).toMatchObject({
      message: "axiom count exceeds the OWL reasoner limit of 1",
      fallbackUsed: true,
    });
  });
});
