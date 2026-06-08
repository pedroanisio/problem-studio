// src/application extension zone — types for the paper read/write paths.
//
// A `NewModelBundle` is the set of frame_core rows for ONE problem, in the
// camelCase wire shape the CRUD layer returns. It is the pivot between the
// product's storage model and the academic-paper document model
// (static/refs/schemas/academic-paper.ts). Fields are intentionally permissive (optional
// strings) so the bundle accepts either DB rows or hand-built fixtures.

export interface NMProblem {
  id: string;
  title: string;
  domain: string;
  target?: string | { statement?: string } | null;
  description?: string | null;
}

export interface NMClaim {
  id: string;
  statement: string;
  kind: string;
  confidenceLevel?: string | null;
  confidenceScore?: string | number | null;
  formalExpression?: string | null;
  lifecycleStatus?: string | null;
  supersededBy?: string | null;
  // Persistence-required fields the academic model lacks (filled by ingest).
  problemId?: string;
  agentId?: string;
  domainContext?: string;
}

export interface NMWork {
  id: string;
  kind: string;
  title: string;
  authorsFreeText?: string[] | null;
  year?: number | null;
  venue?: string | null;
  publisher?: string | null;
  doi?: string | null;
  url?: string | null;
  language?: string | null;
  translationOf?: string | null;
  editionOf?: string | null;
}

export interface NMQuotation {
  id: string;
  workId: string;
  locator: string;
  body: string;
  bodyLanguage: string;
  emphasis?: string | null;
  omissionsPresent?: boolean | null;
  translatedFrom?: string | null;
  problemId?: string;
}

export interface NMEvidence {
  id: string;
  claimId: string;
  workId?: string | null;
  quotationId?: string | null;
  locator?: string | null;
  kind: string;
  extractedText?: string | null;
  note?: string | null;
  // Persistence-required fields (filled by ingest).
  problemId?: string;
  supports?: boolean;
  relevanceScore?: string;
  addedByAgentId?: string;
  addedAt?: string;
}

export interface NMCitation {
  id: string;
  citingClaimId?: string | null;
  citedWorkId: string;
  citedQuotationId?: string | null;
  kind: string;
  rationale?: string | null;
  citingLocator?: string | null;
  problemId?: string;
}

export interface NMFinding {
  id: string;
  statement: string;
  testsHypothesisId?: string | null;
  outcome?: string | null;
  supportedByEvidence?: string[] | null;
  problemId?: string;
}

export interface NewModelBundle {
  problem: NMProblem;
  claims?: NMClaim[];
  works?: NMWork[];
  quotations?: NMQuotation[];
  evidence?: NMEvidence[];
  citations?: NMCitation[];
  findings?: NMFinding[];
}

/** A synthesized agent id stamped on rows ingested from a paper (no agent in
 *  the source document). Surfaced so callers can attribute/rewrite it. */
export const INGEST_AGENT_ID = "agent-ingest";

/** Confidence assigned to an ingested claim whose source omits one — frame_core
 *  requires at least one confidence signal, the academic model does not. */
export const INGEST_DEFAULT_CONFIDENCE = "speculative";
