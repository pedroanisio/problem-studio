// src/application extension zone — READ PATH ("Loading Papers").
//
// Deterministically projects an ALREADY-STRUCTURED academic-paper document
// (static/refs/schemas/academic-paper.ts shape) into frame_core rows ready to persist
// through the CRUD layer. No LLM, no I/O.
//
// SCOPE: this handles the *structured* read path only. Turning raw prose / a PDF
// into the academic-paper structure is the LLM-assisted extraction step, which
// is Phase 1+ and explicitly NOT implemented here (it would need a verification
// layer of its own — PALS's Law). Feed this an academic-paper instance (e.g. one
// that passed RefinedAcademicPaperSchema) and it returns persistable rows.
//
// LOSSY BOUNDARIES (reported in `skipped`, never silent):
//   • frame_core requires fields the academic model lacks; ingest synthesizes
//     them: agentId = INGEST_AGENT_ID, domainContext = problem domain, and a
//     default confidence (INGEST_DEFAULT_CONFIDENCE) when the source omits one.
//   • frame_core evidence requires a work; academic evidence may be work-less →
//     such evidence is skipped.
//   • frame_core citation requires a citing CLAIM; an academic citation that
//     cites only from a section/finding is skipped.
//   • academic-only structure (sections, authors, concepts, equations, …) and
//     claim.derivesFrom / counterReads have no frame_core home and are dropped.

import {
  INGEST_AGENT_ID,
  INGEST_DEFAULT_CONFIDENCE,
  type NewModelBundle,
  type NMCitation,
  type NMClaim,
  type NMEvidence,
  type NMFinding,
  type NMQuotation,
  type NMWork,
} from "./types.js";

interface APaper { id: string; title: string; abstract?: string; subtitle?: string; keywords?: string[] }
interface AConfidence { level?: string; score?: number }
interface AClaim { id: string; kind: string; statement: string; formalExpression?: string; confidence?: AConfidence; lifecycleStatus?: string; supersededBy?: string }
interface AWork { id: string; kind: string; title: string; authorsFreeText?: string[]; year?: number; venue?: string; publisher?: string; doi?: string; url?: string; language?: string; translationOf?: string; editionOf?: string }
interface AQuote { id: string; quotesFrom: string; locator: string; body: string; bodyLanguage: string; emphasis?: string; omissionsPresent?: boolean; translatedFrom?: string }
interface AEvidence { id: string; supports: string[]; kind: string; summary: string; work?: string; quotation?: string; locator?: string }
interface ACitation { id: string; citingClaim?: string; citedWork: string; citedQuotation?: string; kind: string; rationale?: string; citingLocator?: string }
interface AFinding { id: string; statement: string; testsHypothesis?: string; outcome?: string; supportedBy?: string[] }
interface AcademicDoc {
  paper: APaper;
  claims?: AClaim[];
  works?: AWork[];
  quotations?: AQuote[];
  evidence?: AEvidence[];
  citations?: ACitation[];
  findings?: AFinding[];
}

export interface IngestResult {
  bundle: NewModelBundle;
  /** Notes on rows skipped / fields synthesized because frame_core is stricter. */
  skipped: string[];
}

export function ingestAcademicPaper(doc: AcademicDoc, opts: { now?: string } = {}): IngestResult {
  const skipped: string[] = [];
  const problemId = doc.paper.id;
  const domain = doc.paper.keywords?.[0] ?? "general";
  const addedAt = opts.now ?? new Date().toISOString();

  const problem = {
    id: problemId,
    title: doc.paper.title,
    domain,
    target: doc.paper.abstract ?? doc.paper.title,
    description: doc.paper.subtitle,
  };

  const claims: NMClaim[] = (doc.claims ?? []).map((c) => {
    const level = c.confidence?.level;
    const score = c.confidence?.score;
    const confidenceLevel = level ?? (score == null ? INGEST_DEFAULT_CONFIDENCE : undefined);
    if (level == null && score == null) {
      skipped.push(`claim ${c.id}: source omits confidence — defaulted to '${INGEST_DEFAULT_CONFIDENCE}'`);
    }
    return {
      id: c.id,
      problemId,
      agentId: INGEST_AGENT_ID,
      statement: c.statement,
      kind: c.kind,
      formalExpression: c.formalExpression,
      domainContext: domain,
      confidenceLevel,
      confidenceScore: score != null ? String(score) : undefined,
      lifecycleStatus: c.lifecycleStatus ?? "asserted",
      supersededBy: c.supersededBy,
    };
  });

  const works: NMWork[] = (doc.works ?? []).map((w) => ({
    id: w.id,
    kind: w.kind,
    title: w.title,
    authorsFreeText: w.authorsFreeText,
    year: w.year,
    venue: w.venue,
    publisher: w.publisher,
    doi: w.doi,
    url: w.url,
    language: w.language,
    translationOf: w.translationOf,
    editionOf: w.editionOf,
  }));

  const quotations: NMQuotation[] = (doc.quotations ?? []).map((q) => ({
    id: q.id,
    problemId,
    workId: q.quotesFrom,
    locator: q.locator,
    body: q.body,
    bodyLanguage: q.bodyLanguage,
    emphasis: q.emphasis,
    omissionsPresent: q.omissionsPresent,
    translatedFrom: q.translatedFrom,
  }));

  const evidence: NMEvidence[] = [];
  for (const e of doc.evidence ?? []) {
    if (!e.work) {
      skipped.push(`evidence ${e.id}: no work (frame_core evidence requires one) — skipped`);
      continue;
    }
    if (e.supports.length === 0) {
      skipped.push(`evidence ${e.id}: supports no claim — skipped`);
      continue;
    }
    if (e.supports.length > 1) {
      skipped.push(`evidence ${e.id}: supports ${e.supports.length} claims; frame_core keeps the first`);
    }
    evidence.push({
      id: e.id,
      problemId,
      claimId: e.supports[0],
      workId: e.work,
      quotationId: e.quotation,
      locator: e.locator,
      supports: true,
      kind: e.kind,
      extractedText: e.summary,
      note: e.summary,
      addedByAgentId: INGEST_AGENT_ID,
      addedAt,
    });
  }

  const citations: NMCitation[] = [];
  for (const c of doc.citations ?? []) {
    if (!c.citingClaim) {
      skipped.push(`citation ${c.id}: cites from a section/finding, not a claim — skipped`);
      continue;
    }
    citations.push({
      id: c.id,
      problemId,
      citingClaimId: c.citingClaim,
      citedWorkId: c.citedWork,
      citedQuotationId: c.citedQuotation,
      kind: c.kind,
      rationale: c.rationale,
      citingLocator: c.citingLocator,
    });
  }

  const findings: NMFinding[] = (doc.findings ?? []).map((f) => ({
    id: f.id,
    problemId,
    statement: f.statement,
    testsHypothesisId: f.testsHypothesis,
    outcome: f.outcome,
    supportedByEvidence: f.supportedBy,
  }));

  return { bundle: { problem, claims, works, quotations, evidence, citations, findings }, skipped };
}
