---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-04"
---

# Product Definition: Hypothesis-Driven Research Platform

**Working Title:** PALS (Problem-Assertion-Lifecycle System)
**Thesis:** A research platform where every claim and fact is structured, deduplicated via RDF/OWL semantics, and traced through a five-phase hypothesis validation cycle.

> **This is the product-level overview.** The definition is split by layer
> because this repository is **backend-only**:
>
> | Document | Layer | In this repo? |
> |---|---|---|
> | [product-definition-pals-backend.md](./product-definition-pals-backend.md) | Data model, dedup/semantic engine, RDF/SPARQL, lifecycle & generativeness computation, governance, HTTP API, server architecture | **Yes** — the spec this repo is measured against |
> | [product-definition-pals-frontend.md](./product-definition-pals-frontend.md) | North-Star UX, UI surfaces, dashboards, visualizations, user journeys, product features | No — out of scope for this repo |

---

## 1. Product Vision

### Problem

Researchers and AI systems generate claims and findings constantly, but:
- **Duplicates proliferate** — same insight articulated differently, never detected
- **Provenance is opaque** — who said what, when, with what confidence?
- **Validation is informal** — claims live in a state of limbo (asserted? proven? refuted?)
- **Relationships are invisible** — how does this finding relate to prior work?
- **Evidence is fragmented** — citations scattered, no structured trail

### Solution

PALS is a **structured research workspace** where:
1. **Every assertion is a first-class artifact** (claims, facts, findings)
2. **Deduplication is automatic and explainable** (SHACL + OWL + semantic hashing)
3. **Lifecycle is explicit** (asserted → assumed → proven → refuted → superseded)
4. **Evidence is traceable** (citations, quotations, experiments linked and queryable)
5. **Hypotheses drive exploration** (input → synthesis → frontier → closure → evaluation)

### User Experience (North Star)

> A researcher says: *"Time dilation occurs at high speeds."*
> PALS responds: *"This is semantically equivalent to claim #4729 filed 3 months ago with 87% confidence. Would you like to:*
> - *Review the existing claim and add new evidence?*
> - *File this as a distinct variant (e.g., for a different domain)?*
> - *Merge your evidence with the existing claim?"*

The experience that delivers this is specified in the
[frontend document](./product-definition-pals-frontend.md); the engine that makes
it true is specified in the [backend document](./product-definition-pals-backend.md).

---

## 2. Product Philosophy

**PALS is not:**
- ❌ A publishing platform (no peer review process)
- ❌ A knowledge base (no static snapshots)
- ❌ An LLM wrapper (uses LLM only for canonical form extraction)
- ❌ A citation manager (though it manages citations)

**PALS is:**
- ✅ A **structured research workspace** where every assertion is explicit
- ✅ A **deduplication engine** powered by RDF/OWL semantics
- ✅ A **hypothesis tracker** that forces five-phase rigor
- ✅ An **evidence chain** linking claims → works → findings
- ✅ A **governance tool** (audit trails, lifecycle, disputes)

**Core principle:** *Make the invisible visible.*
- Hidden assumptions (postulates) → explicit
- Duplicate thinking (same claim, different words) → detected
- Vague lifecycle (is this proven?) → explicit state
- Scattered evidence (does this work support that claim?) → linked
- Unresolved tensions (what did this NOT solve?) → documented

---

**This is PALS: where hypotheses don't just survive—they live transparent, testable lives.**
