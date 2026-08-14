// FRAME Phase 2 OWL-style reasoner integration.
//
// The preferred production mode is an external OWL reasoner service such as a
// HermiT/Pellet wrapper (`OWL_REASONER_URL`). The built-in fallback implements a
// small deterministic fragment used for local operation and tests: transitive
// entity/property subsumption, mutual-subsumption equivalence, and domain/range
// propagation through subproperties. All outputs are advisory inferences.

import { ExternalInputRejectedError, ExternalServiceError } from "../generated/errors.js";
import {
  circuitBreakerAllowsRequest,
  recordCircuitBreakerFailure,
  recordCircuitBreakerSuccess,
  resetCircuitBreakerRegistry,
  type CircuitBreakerOptions,
  type CircuitBreakerRegistry,
} from "./external-circuit-breaker.js";
import { recordExternalReasoningOutput, recordExternalReasoningRequest } from "./reasoning-observability.js";

export interface OntologyAxiomInput {
  id: string;
  axiomType:
    | "entity_equivalence"
    | "property_equivalence"
    | "entity_subsumption"
    | "property_subsumption"
    | "domain"
    | "range"
    | "disjoint_with";
  subject: string;
  predicate: string;
  object: string;
  confidence?: number | null;
}

export interface ReasoningInferenceOutput {
  inferenceType:
    | "entity_equivalence"
    | "property_equivalence"
    | "entity_subsumption"
    | "property_subsumption"
    | "domain"
    | "range"
    | "shacl_violation";
  subject: string;
  predicate: string;
  object: string;
  confidence: number;
  explanation: string;
  supportingAxiomIds: string[];
}

export interface OwlReasonerConfig {
  url?: string;
  headers?: Record<string, string>;
}

export interface ExternalReasoningFailure {
  service: "owl_reasoner";
  message: string;
  fallbackUsed: boolean;
}

export interface OwlReasonerOptions {
  allowLocalFallback?: boolean;
  timeoutMs?: number;
  maxInferences?: number;
  maxAxioms?: number;
  circuitBreaker?: CircuitBreakerOptions;
}

export class ExternalReasoningServiceError extends Error {
  readonly service = "owl_reasoner";

  constructor(message: string, readonly fallbackUsed: boolean) {
    super(message);
  }
}

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_INFERENCES = 200;
const DEFAULT_MAX_AXIOMS = 1_000;
const owlReasonerCircuitBreakers: CircuitBreakerRegistry = new Map();

export function owlReasonerConfig(): OwlReasonerConfig {
  return { url: process.env.OWL_REASONER_URL };
}

export function isOwlReasonerEnabled(cfg: OwlReasonerConfig = owlReasonerConfig()): boolean {
  return typeof cfg.url === "string" && cfg.url.length > 0;
}

type FetchLike = typeof fetch;

const key = (a: string, b: string, c: string) => `${a}\u0000${b}\u0000${c}`;
const edgeWeight = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? 1 : n);

async function externalReason(
  axioms: OntologyAxiomInput[],
  cfg: OwlReasonerConfig,
  doFetch: FetchLike,
  options: OwlReasonerOptions,
): Promise<ReasoningInferenceOutput[]> {
  const maxAxioms = options.maxAxioms ?? DEFAULT_MAX_AXIOMS;
  if (axioms.length > maxAxioms) {
    recordExternalReasoningRequest("owl_reasoner", "input_rejected");
    throw new ExternalInputRejectedError(
      "owl_reasoner",
      "/axioms",
      "max-axioms",
      `at most ${maxAxioms} axioms`,
      `axiom count exceeds the OWL reasoner limit of ${maxAxioms}`,
    );
  }
  if (!circuitBreakerAllowsRequest(owlReasonerCircuitBreakers, cfg.url!, options.circuitBreaker)) {
    recordExternalReasoningRequest("owl_reasoner", "circuit_open");
    throw new ExternalServiceError("owl_reasoner", "circuit open");
  }
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await doFetch(cfg.url!, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", ...(cfg.headers ?? {}) },
      body: JSON.stringify({ axioms }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));
    if (!res.ok) throw new ExternalServiceError("owl_reasoner", "request failed", res.status, await res.text());
    const body = (await res.json()) as { inferences?: ReasoningInferenceOutput[] };
    const out = Array.isArray(body.inferences) ? body.inferences.slice(0, options.maxInferences ?? DEFAULT_MAX_INFERENCES) : [];
    recordCircuitBreakerSuccess(owlReasonerCircuitBreakers, cfg.url!);
    recordExternalReasoningRequest("owl_reasoner", "success", Date.now() - startedAt);
    recordExternalReasoningOutput("owl_reasoner", "inference", out.length);
    return out;
  } catch (e) {
    recordCircuitBreakerFailure(owlReasonerCircuitBreakers, cfg.url!, options.circuitBreaker);
    recordExternalReasoningRequest("owl_reasoner", "failure", Date.now() - startedAt);
    throw e;
  }
}

function transitiveInferences(
  axioms: OntologyAxiomInput[],
  axiomType: "entity_subsumption" | "property_subsumption",
): ReasoningInferenceOutput[] {
  const direct = axioms.filter((a) => a.axiomType === axiomType);
  const out: ReasoningInferenceOutput[] = [];
  const known = new Map<string, ReasoningInferenceOutput>();
  for (const a of direct) {
    known.set(key(axiomType, a.subject, a.object), {
      inferenceType: axiomType,
      subject: a.subject,
      predicate: a.predicate,
      object: a.object,
      confidence: edgeWeight(a.confidence),
      explanation: `${a.subject} ${a.predicate} ${a.object}`,
      supportingAxiomIds: [a.id],
    });
  }

  let changed = true;
  while (changed) {
    changed = false;
    const edges = Array.from(known.values());
    for (const a of edges) {
      for (const b of edges) {
        if (a.object !== b.subject || a.subject === b.object) continue;
        const k = key(axiomType, a.subject, b.object);
        const alreadyKnownAxiom = axioms.some((x) => key(x.axiomType, x.subject, x.object) === k);
        if (known.has(k) || alreadyKnownAxiom) continue;
        const inferred = {
          inferenceType: axiomType,
          subject: a.subject,
          predicate: a.predicate,
          object: b.object,
          confidence: Math.min(a.confidence, b.confidence),
          explanation: `${a.explanation}; ${b.explanation}`,
          supportingAxiomIds: Array.from(new Set([...a.supportingAxiomIds, ...b.supportingAxiomIds])),
        };
        known.set(k, inferred);
        out.push(inferred);
        changed = true;
      }
    }
  }
  return out;
}

function mutualSubsumptionEquivalences(
  axioms: OntologyAxiomInput[],
  subsumptionType: "entity_subsumption" | "property_subsumption",
  equivalenceType: "entity_equivalence" | "property_equivalence",
): ReasoningInferenceOutput[] {
  const subs = axioms.filter((a) => a.axiomType === subsumptionType);
  const out: ReasoningInferenceOutput[] = [];
  for (const a of subs) {
    const reverse = subs.find((b) => b.subject === a.object && b.object === a.subject);
    if (!reverse || a.subject > a.object) continue;
    const alreadyKnown = axioms.some(
      (x) =>
        x.axiomType === equivalenceType &&
        ((x.subject === a.subject && x.object === a.object) || (x.subject === a.object && x.object === a.subject)),
    );
    if (alreadyKnown) continue;
    out.push({
      inferenceType: equivalenceType,
      subject: a.subject,
      predicate: equivalenceType === "entity_equivalence" ? "same_as" : "equivalent_property",
      object: a.object,
      confidence: Math.min(edgeWeight(a.confidence), edgeWeight(reverse.confidence)),
      explanation: `${a.subject} and ${a.object} subsume each other`,
      supportingAxiomIds: [a.id, reverse.id],
    });
  }
  return out;
}

function propagatedDomainRange(axioms: OntologyAxiomInput[]): ReasoningInferenceOutput[] {
  const subprops = axioms.filter((a) => a.axiomType === "property_subsumption");
  const constraints = axioms.filter((a) => a.axiomType === "domain" || a.axiomType === "range");
  const out: ReasoningInferenceOutput[] = [];
  for (const sub of subprops) {
    for (const c of constraints) {
      if (c.subject !== sub.object) continue;
      const alreadyKnown = axioms.some(
        (a) => a.axiomType === c.axiomType && a.subject === sub.subject && a.object === c.object,
      );
      if (alreadyKnown) continue;
      const inferenceType = c.axiomType === "domain" ? "domain" : "range";
      out.push({
        inferenceType,
        subject: sub.subject,
        predicate: c.predicate,
        object: c.object,
        confidence: Math.min(edgeWeight(sub.confidence), edgeWeight(c.confidence)),
        explanation: `${sub.subject} ${sub.predicate} ${sub.object}; ${sub.object} has ${c.axiomType} ${c.object}`,
        supportingAxiomIds: [sub.id, c.id],
      });
    }
  }
  return out;
}

export function localOwlReason(axioms: OntologyAxiomInput[]): ReasoningInferenceOutput[] {
  const candidates = [
    ...transitiveInferences(axioms, "entity_subsumption"),
    ...transitiveInferences(axioms, "property_subsumption"),
    ...mutualSubsumptionEquivalences(axioms, "entity_subsumption", "entity_equivalence"),
    ...mutualSubsumptionEquivalences(axioms, "property_subsumption", "property_equivalence"),
    ...propagatedDomainRange(axioms),
  ];
  const seen = new Set<string>();
  return candidates.filter((c) => {
    const k = key(c.inferenceType, c.subject, c.object);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function runOwlReasoner(
  axioms: OntologyAxiomInput[],
  cfg: OwlReasonerConfig = owlReasonerConfig(),
  doFetch: FetchLike = fetch,
  options: OwlReasonerOptions = {},
): Promise<{ reasoner: string; inferences: ReasoningInferenceOutput[]; externalFailure?: ExternalReasoningFailure }> {
  if (isOwlReasonerEnabled(cfg)) {
    try {
      return {
        reasoner: "external_owl_reasoner",
        inferences: await externalReason(axioms, cfg, doFetch, options),
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (options.allowLocalFallback) {
        return {
          reasoner: "external_owl_reasoner_fallback_local_owl_fragment_v1",
          inferences: localOwlReason(axioms).slice(0, options.maxInferences ?? DEFAULT_MAX_INFERENCES),
          externalFailure: { service: "owl_reasoner", message, fallbackUsed: true },
        };
      }
      if (e instanceof ExternalInputRejectedError) throw e;
      throw new ExternalReasoningServiceError(message, false);
    }
  }
  return {
    reasoner: "local_owl_fragment_v1",
    inferences: localOwlReason(axioms).slice(0, options.maxInferences ?? DEFAULT_MAX_INFERENCES),
  };
}

export function resetOwlReasonerCircuitBreakerForTests(): void {
  resetCircuitBreakerRegistry(owlReasonerCircuitBreakers);
}
