---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-04"
---

# Product Definition: FRAME

**Name:** FRAME — **F**ormulate · **R**esearch · **A**ttack · **M**erge · **E**valuate
**Thesis:** A research platform where every claim and fact is structured, deduplicated by semantic equivalence, and traced through a five-phase hypothesis validation cycle. The acronym names the *arc* of the work; the operational five phases are defined in §3.

> **This is the product-level overview** — the vision and philosophy. The
> definition is split by layer because this repository is **backend-only**:
>
> | Document | Layer | In this repo? |
> |---|---|---|
> | [product-definition-frame-backend.md](./product-definition-frame-backend.md) | Data model, dedup/semantic engine, RDF/SPARQL, lifecycle & generativeness computation, governance, HTTP API, server architecture | **Yes** — the spec this repo is measured against |
> | [product-definition-frame-frontend.md](./product-definition-frame-frontend.md) | North-Star UX, UI surfaces, dashboards, visualizations, user journeys | No — out of scope for this repo |

---

## 1. The Problem

Researchers and AI systems generate claims and findings constantly, but the work
decays as fast as it accumulates:

- **Duplicates proliferate** — the same insight, articulated differently, is never detected.
- **Provenance is opaque** — who said what, when, and with what confidence?
- **Validation is informal** — claims live in limbo (asserted? proven? refuted?).
- **Relationships are invisible** — how does this finding relate to prior work?
- **Evidence is fragmented** — citations are scattered, with no structured trail.

The cost is not just messiness: it is *re-work* and *false novelty*. Effort is
spent re-deriving what is already known, and "new" claims are often old ones in
fresh words.

## 2. The Solution

FRAME is a **structured research workspace** where:

1. **Every assertion is a first-class artifact** — claims, facts, and findings, not prose.
2. **Deduplication is automatic and explainable** — a restated claim is detected and traced to the original.
3. **Lifecycle is explicit** — `asserted → assumed → proven → refuted → superseded`.
4. **Evidence is traceable** — citations, quotations, and experiments are linked and queryable.
5. **Hypotheses drive exploration** — input → synthesis → frontier → closure → evaluation.

## 3. The Hypothesis Spine

FRAME organizes research around a single backbone: the **hypothesis**. Every phase
exists to form, test, or retire a conjecture about what is true, possible, or
generative — so effort is always *directed*, never passive collection.

The cycle has five phases:

1. **Input** — gather knowledge aimed at a hypothesis: evidence, counterexamples, conceptual building blocks.
2. **Synthesis** — recombine concepts to strengthen the hypothesis, expose its weak points, or spawn child hypotheses.
3. **Frontier** — apply the hypothesis to genuinely open problems it predicts it can move.
4. **Closure** — re-solve already-solved problems *better*, to test the hypothesis's reach and generality.
5. **Evaluate** — judge whether the hypothesis proved generative across the prior four phases, then **refine, spawn, archive, or compound** it.

Evaluation feeds back into Input: a kept hypothesis is sharpened and cycles again;
a dead one is archived before it drains more effort.

The shape is **scale-invariant** — the same five phases repeat from a single claim
up to an entire research agenda — and hypotheses live at three scales: *micro*
("concept X combines with Y"), *mid* ("this approach solves open problem Z"), and
*macro* ("domains A and B share deep structure").

> The acronym **FRAME** (Formulate · Research · Attack · Merge · Evaluate) is a
> mnemonic for this arc — *Merge* is where deduplication folds a restatement into
> the claim it duplicates — not a separate phase taxonomy. The authoritative model
> is the five phases above; what the system actually *computes and persists* per
> phase, and how generativeness is scored, is in the
> [backend definition](./product-definition-frame-backend.md) (§2 capabilities,
> §5 mechanics).

## 4. User Experience (North Star)

> A researcher says: *"Time dilation occurs at high speeds."*
> FRAME responds: *"This is semantically equivalent to claim #4729, filed 3 months ago with 87% confidence. Would you like to:*
> - *Review the existing claim and add new evidence?*
> - *File this as a distinct variant (e.g., for a different domain)?*
> - *Merge your evidence with the existing claim?"*

The experience that delivers this is specified in the
[frontend definition](./product-definition-frame-frontend.md); the engine that
makes it true is specified in the
[backend definition](./product-definition-frame-backend.md).

## 5. Product Philosophy

**FRAME is not:**
- ❌ A publishing platform (no peer-review process).
- ❌ A knowledge base (no static snapshots).
- ❌ An LLM wrapper (an LLM enters, at most, to extract a claim's canonical form — never as the reasoning engine).
- ❌ A citation manager (though it manages citations).

**FRAME is:**
- ✅ A **structured research workspace** where every assertion is explicit.
- ✅ A **deduplication engine** keyed on semantic equivalence.
- ✅ A **hypothesis tracker** that enforces five-phase rigor.
- ✅ An **evidence chain** linking claims → works → findings.
- ✅ A **governance tool** (audit trails, lifecycle, disputes).

**Core principle:** *Make the invisible visible.*
- Hidden assumptions (postulates) → explicit.
- Duplicate thinking (same claim, different words) → detected.
- Vague lifecycle (is this proven?) → explicit state.
- Scattered evidence (does this work support that claim?) → linked.
- Unresolved tensions (what did this *not* solve?) → documented.

## 6. Where the Product Is Today

This document is the **vision**; the backend is built toward it in phases, and the
gap is stated plainly rather than implied (PALS's Law — no unverifiable surface).

- **Shipped (Phase 0):** structured claims/facts with explicit lifecycle and
  provenance, an evidence chain, and **hash-only deduplication** — exact
  canonical-hash matching within a problem, with an audit trail.
- **Shipped (Phase 1):** curated semantic deduplication, RDF/Turtle export,
  Fuseki-backed SPARQL, and SHACL validation. Semantic matches are review-only
  signals, not write gates.
- **Shipped (Phase 2):** advisory canonical-triple extraction and OWL-style
  reasoning. External NLP/LLM extractors (`CANONICAL_EXTRACTOR_URL`) and external
  OWL reasoners (`OWL_REASONER_URL`) can be plugged in, but their outputs are
  persisted as candidates/inferences and require explicit acceptance before they
  mutate claims, facts, equivalences, or ontology axioms.

The authoritative phase-by-phase status lives in the
[backend roadmap](./product-definition-frame-backend.md#7-backend-roadmap).

---

**This is FRAME: where hypotheses don't just survive — they live transparent, testable lives.**
