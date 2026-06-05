import { metrics } from "../generated/middleware/observability.js";

export type ExternalReasoningServiceName = "canonical_extractor" | "owl_reasoner";

export type ExternalReasoningRequestOutcome = "success" | "failure" | "circuit_open" | "input_rejected";

export function recordExternalReasoningRequest(
  service: ExternalReasoningServiceName,
  outcome: ExternalReasoningRequestOutcome,
  durationMs?: number,
): void {
  const labels = { service, outcome };
  metrics.counter("reasoning_external_requests_total", "External reasoning-service requests by service and outcome.").inc(labels);
  if (durationMs !== undefined) {
    metrics
      .histogram(
        "reasoning_external_request_duration_seconds",
        "External reasoning-service request duration in seconds by service and outcome.",
      )
      .observe(durationMs / 1_000, labels);
  }
}

export function recordExternalReasoningOutput(
  service: ExternalReasoningServiceName,
  output: "candidate" | "inference",
  count: number,
): void {
  if (count <= 0) return;
  metrics
    .counter("reasoning_external_outputs_total", "External reasoning-service accepted output count by service and output type.")
    .inc({ service, output }, count);
}

export function recordExternalReasoningFilteredOutputs(service: ExternalReasoningServiceName, count: number): void {
  if (count <= 0) return;
  metrics
    .counter(
      "reasoning_external_filtered_outputs_total",
      "External reasoning-service outputs filtered by backend contract validation.",
    )
    .inc({ service }, count);
}

export function confidenceBand(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return "unknown";
  if (n < 0.5) return "0.0-0.5";
  if (n < 0.8) return "0.5-0.8";
  return "0.8-1.0";
}

export function recordReasoningExtractRequest(problemId: string, sourceTable: string, method: string, candidateCount: number): void {
  const labels = { problem_id: problemId, source_table: sourceTable, method };
  metrics.counter("reasoning_extract_requests_total", "Canonical triple extract requests by problem, source table, and method.").inc(labels);
  if (candidateCount > 0) {
    metrics
      .counter("reasoning_extract_candidates_total", "Canonical triple candidates returned by problem, source table, and method.")
      .inc(labels, candidateCount);
  }
}

export function recordReasoningInferenceRequest(
  problemId: string,
  reasoner: string,
  axiomCount: number,
  inferenceCount: number,
): void {
  const labels = { problem_id: problemId, reasoner };
  metrics.counter("reasoning_infer_requests_total", "Reasoning inference requests by problem and reasoner.").inc(labels);
  if (axiomCount > 0) {
    metrics.counter("reasoning_infer_axioms_total", "Axioms submitted to reasoning requests by problem and reasoner.").inc(labels, axiomCount);
  }
  if (inferenceCount > 0) {
    metrics
      .counter("reasoning_infer_inferences_total", "Reasoning inferences returned by problem and reasoner.")
      .inc(labels, inferenceCount);
  }
}

export function recordReasoningReviewDecision(
  artifactType: "canonical_triple_candidate" | "reasoning_inference",
  reviewerId: string,
  outcome: "accepted" | "rejected",
  confidence: unknown,
): void {
  metrics
    .counter("reasoning_review_decisions_total", "Reasoning review decisions by artifact, reviewer, outcome, and confidence band.")
    .inc({ artifact_type: artifactType, reviewer_id: reviewerId, outcome, confidence_band: confidenceBand(confidence) });
}

export function recordReasoningMaterialization(
  artifactType: "canonical_triple_candidate" | "reasoning_inference",
  targetTable: string,
  outcome: "success" | "failure",
): void {
  metrics
    .counter("reasoning_materializations_total", "Reasoning materialization outcomes by artifact and target table.")
    .inc({ artifact_type: artifactType, target_table: targetTable, outcome });
}

export function recordDuplicateInferenceSuppression(problemId: string, reasoner: string, count: number): void {
  if (count <= 0) return;
  metrics
    .counter("reasoning_duplicate_inferences_suppressed_total", "Duplicate reasoning inferences suppressed before persistence.")
    .inc({ problem_id: problemId, reasoner }, count);
}
