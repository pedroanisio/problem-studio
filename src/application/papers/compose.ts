// src/application extension zone — WRITE PATH ("Writing Papers").
//
// Deterministically projects a problem's frame_core rows (a NewModelBundle) into
// an academic-paper document (static/refs/schemas/academic-paper.ts shape). No LLM, no
// I/O: pure data reshaping. The output is intended to pass
// RefinedAcademicPaperSchema, so this module also enforces referential
// soundness — any reference to an id absent from the bundle is pruned and
// reported in `dropped` rather than emitted as a dangling edge (PALS's Law: the
// projection's own output is verified, not trusted).
//
// LOSSY BOUNDARIES (documented, not hidden):
//   • frame_core has no sections/authors/concepts/equations/etc.; claims and
//     findings are attached to a single synthetic `section-body`.
//   • paper.epistemicMethod/format/language/year have no frame_core source and
//     are defaulted (theoretical / monograph / en / opts.defaultYear).
//   • evidence.kind values unique to frame_core (experiment, expert-opinion) map
//     to the nearest academic kind (data).

import { toAcademicId } from "./ids.js";
import type { NewModelBundle, NMClaim } from "./types.js";

const ACADEMIC_EVIDENCE_KINDS = new Set([
  "data",
  "derivation",
  "citation",
  "observation",
  "exemplar",
  "textual-passage",
  "thought-experiment",
]);

export interface ComposeResult {
  doc: Record<string, unknown>;
  /** Human-readable notes on references pruned / fields downgraded for validity. */
  dropped: string[];
}

function omitNullish<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out as T;
}

function targetText(t: NewModelBundle["problem"]["target"]): string | undefined {
  if (typeof t === "string") return t;
  if (t && typeof t === "object" && typeof t.statement === "string") return t.statement;
  return undefined;
}

function toConfidence(c: NMClaim): { level?: string; score?: number } | undefined {
  const out: { level?: string; score?: number } = {};
  if (c.confidenceLevel != null) out.level = c.confidenceLevel;
  if (c.confidenceScore != null) {
    out.score = typeof c.confidenceScore === "string" ? Number(c.confidenceScore) : c.confidenceScore;
  }
  return out.level !== undefined || out.score !== undefined ? out : undefined;
}

export function composeAcademicPaper(
  bundle: NewModelBundle,
  opts: { defaultYear?: number; language?: string } = {},
): ComposeResult {
  const dropped: string[] = [];
  const paperId = toAcademicId("paper", bundle.problem.id);
  const SECTION_ID = "section-body";

  // Pre-index the academic ids present in the bundle so references can be pruned.
  const claimId = new Map((bundle.claims ?? []).map((c) => [c.id, toAcademicId("claim", c.id)]));
  const workId = new Map((bundle.works ?? []).map((w) => [w.id, toAcademicId("work", w.id)]));
  const quoteId = new Map((bundle.quotations ?? []).map((q) => [q.id, toAcademicId("quote", q.id)]));
  const evidenceId = new Map((bundle.evidence ?? []).map((e) => [e.id, toAcademicId("evidence", e.id)]));
  const claimKind = new Map((bundle.claims ?? []).map((c) => [c.id, c.kind]));

  const paper = omitNullish({
    id: paperId,
    title: bundle.problem.title,
    abstract: bundle.problem.description ?? targetText(bundle.problem.target),
    language: opts.language ?? "en",
    // `descriptive` is the only structurally-neutral method: theoretical demands
    // an Equation, empirical demands a hypothesis + data evidence, etc. — none of
    // which frame_core guarantees. We don't claim a method we can't substantiate.
    epistemicMethod: "descriptive",
    format: "monograph",
    year: opts.defaultYear ?? new Date().getFullYear(),
    keywords: bundle.problem.domain ? [bundle.problem.domain] : undefined,
  });

  const sections = [
    { id: SECTION_ID, paper: paperId, label: "Body", title: bundle.problem.title, order: 0, role: "body" },
  ];

  // The academic schema requires ≥1 author, each with ≥1 affiliation. frame_core
  // carries no authorship, so we emit one explicitly-synthetic author/affiliation
  // and say so. Callers that have real agent data should overwrite these.
  const AFFIL_ID = "affil-composed";
  const affiliations = [{ id: AFFIL_ID, institution: "Problem Studio (synthesized)" }];
  const authors = [
    {
      id: "author-composed",
      paper: paperId,
      fullName: "Problem Studio (composed)",
      familyName: "Studio",
      givenNames: "Problem",
      role: "lead",
      position: "first",
      affiliations: [AFFIL_ID],
    },
  ];
  dropped.push("paper: synthesized placeholder author/affiliation (frame_core has no authorship)");

  const claims = (bundle.claims ?? []).map((c) => {
    const id = claimId.get(c.id)!;
    let lifecycleStatus = c.lifecycleStatus ?? undefined;
    let supersededBy: string | undefined;
    if (c.supersededBy != null) {
      const target = claimId.get(c.supersededBy);
      if (target) supersededBy = target;
      else dropped.push(`claim ${id}: supersededBy '${c.supersededBy}' not in bundle — reference dropped`);
    }
    // Keep the superseded invariant satisfied: no replacement → not superseded.
    if (lifecycleStatus === "superseded" && supersededBy === undefined) {
      lifecycleStatus = "asserted";
      dropped.push(`claim ${id}: 'superseded' downgraded to 'asserted' (no in-bundle replacement)`);
    }
    return omitNullish({
      id,
      paper: paperId,
      section: SECTION_ID,
      kind: c.kind,
      statement: c.statement,
      formalExpression: c.formalExpression ?? undefined,
      confidence: toConfidence(c),
      lifecycleStatus,
      supersededBy,
    });
  });

  const works = (bundle.works ?? []).map((w) =>
    omitNullish({
      id: workId.get(w.id)!,
      kind: w.kind,
      title: w.title,
      authorsFreeText: w.authorsFreeText ?? undefined,
      year: w.year ?? undefined,
      venue: w.venue ?? undefined,
      publisher: w.publisher ?? undefined,
      doi: w.doi ?? undefined,
      url: w.url ?? undefined,
      language: w.language ?? undefined,
      translationOf: w.translationOf ? workId.get(w.translationOf) : undefined,
      editionOf: w.editionOf ? workId.get(w.editionOf) : undefined,
    }),
  );

  const quotations: Record<string, unknown>[] = [];
  const emittedQuotes = new Set<string>();
  for (const q of bundle.quotations ?? []) {
    const id = quoteId.get(q.id)!;
    const quotesFrom = workId.get(q.workId);
    if (!quotesFrom) {
      dropped.push(`quotation ${id}: work '${q.workId}' not in bundle — quotation dropped`);
      continue;
    }
    emittedQuotes.add(id);
    quotations.push(
      omitNullish({
        id,
        paper: paperId,
        quotesFrom,
        locator: q.locator,
        body: q.body,
        bodyLanguage: q.bodyLanguage,
        emphasis: q.emphasis ?? undefined,
        omissionsPresent: q.omissionsPresent ?? undefined,
        translatedFrom: q.translatedFrom ? quoteId.get(q.translatedFrom) : undefined,
      }),
    );
  }
  /** Resolve a quotation reference only if that quotation was actually emitted. */
  const liveQuote = (raw?: string | null): string | undefined => {
    if (raw == null) return undefined;
    const id = quoteId.get(raw);
    return id && emittedQuotes.has(id) ? id : undefined;
  };

  const evidence: Record<string, unknown>[] = [];
  for (const e of bundle.evidence ?? []) {
    const id = evidenceId.get(e.id)!;
    const supportClaim = claimId.get(e.claimId);
    if (!supportClaim) {
      dropped.push(`evidence ${id}: claim '${e.claimId}' not in bundle — evidence dropped`);
      continue;
    }
    const kind = ACADEMIC_EVIDENCE_KINDS.has(e.kind) ? e.kind : "data";
    if (kind !== e.kind) dropped.push(`evidence ${id}: kind '${e.kind}' mapped to 'data'`);
    evidence.push(
      omitNullish({
        id,
        paper: paperId,
        supports: [supportClaim],
        kind,
        summary: e.note ?? e.extractedText ?? `${e.kind} evidence`,
        work: e.workId ? workId.get(e.workId) : undefined,
        quotation: liveQuote(e.quotationId),
        locator: e.locator ?? undefined,
      }),
    );
  }

  const citations: Record<string, unknown>[] = [];
  for (const c of bundle.citations ?? []) {
    const id = toAcademicId("citation", c.id);
    const citedWork = workId.get(c.citedWorkId);
    if (!citedWork) {
      dropped.push(`citation ${id}: citedWork '${c.citedWorkId}' not in bundle — citation dropped`);
      continue;
    }
    citations.push(
      omitNullish({
        id,
        paper: paperId,
        citingClaim: c.citingClaimId ? claimId.get(c.citingClaimId) : undefined,
        citedWork,
        citedQuotation: liveQuote(c.citedQuotationId),
        kind: c.kind,
        rationale: c.rationale ?? undefined,
        citingLocator: c.citingLocator ?? undefined,
      }),
    );
  }

  const findings = (bundle.findings ?? []).map((f) => {
    // academic rule: a Finding may only test a Claim of kind 'hypothesis'.
    let tests: string | undefined;
    if (f.testsHypothesisId) {
      const academic = claimId.get(f.testsHypothesisId);
      if (academic && claimKind.get(f.testsHypothesisId) === "hypothesis") tests = academic;
      else if (academic) {
        dropped.push(
          `finding ${toAcademicId("finding", f.id)}: testsHypothesis '${f.testsHypothesisId}' is not a hypothesis-kind claim — reference dropped`,
        );
      }
    }
    const supportedBy = (f.supportedByEvidence ?? [])
      .map((eid) => evidenceId.get(eid))
      .filter((x): x is string => x !== undefined);
    return omitNullish({
      id: toAcademicId("finding", f.id),
      paper: paperId,
      section: SECTION_ID,
      statement: f.statement,
      testsHypothesis: tests,
      // outcome is only meaningful against a hypothesis; drop it if tests was dropped.
      outcome: tests ? (f.outcome ?? undefined) : undefined,
      supportedBy: supportedBy.length ? supportedBy : undefined,
    });
  });

  const doc = { paper, authors, affiliations, sections, claims, works, quotations, evidence, citations, findings };
  return { doc, dropped };
}
