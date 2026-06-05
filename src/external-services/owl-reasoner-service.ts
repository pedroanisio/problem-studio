import Fastify, { type FastifyInstance } from "fastify";

import {
  localOwlReason,
  type OntologyAxiomInput,
  type ReasoningInferenceOutput,
} from "../infrastructure/owl-reasoner.js";

export type OwlReasonerAdapter = (axioms: OntologyAxiomInput[]) => Promise<unknown[]> | unknown[];

export interface OwlReasonerServiceOptions {
  adapter?: OwlReasonerAdapter;
  maxAxioms?: number;
  maxInferences?: number;
}

const DEFAULT_MAX_AXIOMS = 1_000;
const DEFAULT_MAX_INFERENCES = 200;

const AXIOM_TYPES = new Set<OntologyAxiomInput["axiomType"]>([
  "entity_equivalence",
  "property_equivalence",
  "entity_subsumption",
  "property_subsumption",
  "domain",
  "range",
  "disjoint_with",
]);

const INFERENCE_TYPES = new Set<ReasoningInferenceOutput["inferenceType"]>([
  "entity_equivalence",
  "property_equivalence",
  "entity_subsumption",
  "property_subsumption",
  "domain",
  "range",
  "shacl_violation",
]);

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const out = value.trim();
  return out.length > 0 ? out : undefined;
}

function confidence(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(1, value));
}

function normalizeAxiom(value: unknown): OntologyAxiomInput | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const id = cleanText(raw.id);
  const axiomType = cleanText(raw.axiomType);
  const subject = cleanText(raw.subject);
  const predicate = cleanText(raw.predicate);
  const object = cleanText(raw.object);
  if (!id || !axiomType || !AXIOM_TYPES.has(axiomType as OntologyAxiomInput["axiomType"]) || !subject || !predicate || !object) {
    return undefined;
  }
  const c = raw.confidence == null ? undefined : confidence(raw.confidence);
  if (raw.confidence != null && c === undefined) return undefined;
  return {
    id,
    axiomType: axiomType as OntologyAxiomInput["axiomType"],
    subject,
    predicate,
    object,
    confidence: c,
  };
}

function normalizeInference(value: unknown): ReasoningInferenceOutput | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const inferenceType = cleanText(raw.inferenceType);
  const subject = cleanText(raw.subject);
  const predicate = cleanText(raw.predicate);
  const object = cleanText(raw.object);
  const explanation = cleanText(raw.explanation);
  const c = confidence(raw.confidence);
  const supportingAxiomIds = Array.isArray(raw.supportingAxiomIds)
    ? raw.supportingAxiomIds.map(cleanText).filter((id): id is string => id !== undefined)
    : undefined;
  if (
    !inferenceType ||
    !INFERENCE_TYPES.has(inferenceType as ReasoningInferenceOutput["inferenceType"]) ||
    !subject ||
    !predicate ||
    !object ||
    c === undefined ||
    !explanation ||
    !supportingAxiomIds
  ) {
    return undefined;
  }
  return {
    inferenceType: inferenceType as ReasoningInferenceOutput["inferenceType"],
    subject,
    predicate,
    object,
    confidence: c,
    explanation,
    supportingAxiomIds,
  };
}

function requestAxioms(body: unknown): OntologyAxiomInput[] | undefined {
  if (!body || typeof body !== "object") return undefined;
  const axioms = (body as Record<string, unknown>).axioms;
  if (!Array.isArray(axioms)) return undefined;
  const normalized = axioms.map(normalizeAxiom);
  if (normalized.some((a) => a === undefined)) return undefined;
  return normalized as OntologyAxiomInput[];
}

export async function buildOwlReasonerService(options: OwlReasonerServiceOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const adapter = options.adapter ?? ((axioms: OntologyAxiomInput[]) => localOwlReason(axioms));
  const maxAxioms = options.maxAxioms ?? DEFAULT_MAX_AXIOMS;
  const maxInferences = options.maxInferences ?? DEFAULT_MAX_INFERENCES;

  async function handleReason(req: { body: unknown }, reply: { code: (statusCode: number) => typeof reply }) {
    const axioms = requestAxioms(req.body);
    if (!axioms) {
      reply.code(400);
      return { error: "invalid_request", detail: "body.axioms must contain valid ontology axioms" };
    }
    if (axioms.length > maxAxioms) {
      reply.code(413);
      return { error: "too_many_axioms", detail: `axiom count exceeds ${maxAxioms}` };
    }

    const rawInferences = await adapter(axioms);
    const inferences = (Array.isArray(rawInferences) ? rawInferences : [])
      .map(normalizeInference)
      .filter((i): i is ReasoningInferenceOutput => i !== undefined)
      .slice(0, maxInferences);
    return { inferences };
  }

  app.post("/", handleReason);
  app.post("/reason", handleReason);
  app.get("/healthz", async () => ({ ok: true }));

  return app;
}
