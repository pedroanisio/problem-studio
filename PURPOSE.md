---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 (1M context) via Claude Code (purpose-md skill)"
  date: "2026-07-23"
---

# Problem Studio (FRAME) — Purpose

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](./DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

## Why We Built This

Researchers and AI systems generate claims constantly, and the work decays about as fast as it accumulates. The same insight, phrased three ways, is filed three times and never recognized as one. Who asserted a thing, when, and from what source goes opaque. Validation stays informal, so a claim sits in limbo — asserted? assumed? proven? refuted? Relationships between findings live in prose instead of as answerable questions, and the evidence behind them scatters into citations nobody can trace.

The cost is not merely mess. It is **re-work and false novelty**: effort spent re-deriving what is already known, and "new" claims that are old ones in fresh words.

We believe the cure is to stop keeping the important parts in people's heads and in prose. **Make the invisible visible** — hidden assumptions become explicit, duplicate thinking is detected and traced to the original, vague status becomes a recorded state, scattered evidence becomes linked, and what an approach did *not* solve is written down rather than quietly dropped. A record built this way can be picked up by the next worker without having to trust anyone.

This document states the **belief**. [FRAME-VISION.md](./FRAME-VISION.md) states the
**target state** that belief commits us to — a map drawn while escaping the maze, a
disciplined bookkeeper, a ledger that preserves the path and not merely the
conclusion. Where the two touch, the vision is the more specific standard and wins:
the principles below are its consequences, not independent commitments. What has
been built toward it so far is in [CHANGELOG.md](./CHANGELOG.md), decision by
decision, and the decisions themselves are indexed at
[docs/README.md](./docs/README.md).

---

## How We Approach This

- **Make the invisible explicit, then machine-checkable** — anything a person would be tempted to type by hand (a frontier, a confidence, a verdict, a lifecycle label) is derived from the records beneath it, so it cannot drift.
- **No unverified authority (PALS's Law)** — a language model will always produce some error, so the *absence* of output verification is a design defect, not a runtime bug. Model and reasoner output is persisted as pending candidates and inferences; only explicit acceptance makes it authoritative.
- **Nothing is taken for granted** — any statement not backed by a logical definition or a verifiable reference may be wrong, and is marked as such. Uncertainty is declared, never smoothed over.
- **Honesty about epistemic status** — recalled is not verified, preprint is not published, provisional is not confirmed, proposing is not executing, corroboration is not proof. Each gap gets its own marker.
- **Gaps are surfaced, not hidden** — absent capabilities are marked absent rather than stubbed; specified-but-unbuilt is stated plainly rather than implied to exist.
- **Operator-owned, not generator-owned** — the whole codebase is maintained by the operator. Automation may assist, but it has no independent authority: it reads from the source of truth and emits derived artifacts, or it produces reviewable patches.
- **Additive, verified extension** — the model grows by adding justified, validated fields; never by bending the laws and separations the framework rests on.

---

## What It Does

### Core capabilities

- A **structured research workspace** where every assertion — claim, fact, finding — is a first-class artifact rather than prose.
- A **deduplication engine** keyed on semantic equivalence, so a restatement is detected and traced to the claim it duplicates.
- An **explicit lifecycle** (`asserted → assumed → proven → refuted → superseded`) with an audit trail.
- An **evidence chain** linking claims to works to findings, with graded evidence and peer-review status.
- A **hypothesis cycle** — Input · Synthesis · Frontier · Closure · Evaluate — that keeps effort directed at a conjecture instead of pooling into unsorted notes.

This repository is the **backend** — the data model, the deduplication and semantic-validation engine, the RDF/SPARQL layer, governance, and the HTTP API.

### What This Is Not

FRAME is **not**:

- **A publishing platform** — there is no peer-review gate.
- **A static knowledge base** — there are no frozen snapshots; the graph lives.
- **An LLM wrapper** — a language model enters, at most, to extract a claim's canonical form, and never as the reasoning engine or as an authority.
- **A citation manager** — though it manages citations, as a side effect of being something larger.

And this repository is not the frontend: UX, dashboards, and visualizations are out of scope here.

---

## Who This Is For

- **Researchers and research teams** — get a record where duplicate work is caught, status is explicit, and the evidence behind a claim is traceable.
- **AI agents working a problem** — get a substrate whose contracts are machine-checkable and whose outputs are gated behind explicit acceptance, so agent work can enter the record without being trusted on sight.
- **Reviewers and maintainers** — get audit trails, disputes, and derived-not-asserted summaries, so the standing of a problem cannot be quietly rewritten by one optimistic session.
- **Contributors** — get a stable rule for judging a change: does it make the invisible explicit and checkable, and does it keep unverified output out of the authoritative path?

---

## Provenance

Every belief above is drawn from documents already in this repository. Nothing here is new intent.

| Statement | Source |
|---|---|
| Work decays: duplicates, opaque provenance, informal validation, invisible relationships, fragmented evidence; the cost is re-work and false novelty | [`docs/product/product-definition-frame.md`](./docs/product/product-definition-frame.md) §1; [`docs/product/frame-guide.md`](./docs/product/frame-guide.md) "What FRAME is, and the problem it solves"; [`docs/product/product-definition-frame-backend.md`](./docs/product/product-definition-frame-backend.md) §1 |
| "Make the invisible visible"; the five commitments that follow from it | [`docs/product/product-definition-frame.md`](./docs/product/product-definition-frame.md) §5 (core principle); [`docs/product/frame-guide.md`](./docs/product/frame-guide.md) |
| Derived, not asserted; honesty about epistemic status; proposing is not executing; gaps surfaced not hidden; additive and verified extension | [`docs/product/frame-guide.md`](./docs/product/frame-guide.md) (recurring commitments) |
| PALS's Law — LLM output is untrusted by default; verification is architectural, not post-processing; review pipeline with explicit acceptance | [`CLAUDE.md`](./CLAUDE.md) "LLM Output Verification — Architectural Requirement (PALS's LAW)"; [`docs/product/frame-guide.md`](./docs/product/frame-guide.md); [`docs/product/product-definition-frame.md`](./docs/product/product-definition-frame.md) §6 (Phase 2) |
| Nothing taken for granted without a logical definition or verifiable reference | [`DISCLAIMER.md`](./DISCLAIMER.md); [`CLAUDE.md`](./CLAUDE.md) Rule 2 and Rule 5 |
| Operator-owned, not generator-owned; automation has no independent authority | [`docs/adr/0002-operator-owned-codebase.md`](./docs/adr/0002-operator-owned-codebase.md) §2 |
| Core capabilities; lifecycle states; the five-phase hypothesis cycle | [`docs/product/product-definition-frame.md`](./docs/product/product-definition-frame.md) §2–§3, §5 |
| What FRAME is **not** (publishing platform · static knowledge base · LLM wrapper · citation manager) | [`docs/product/frame-guide.md`](./docs/product/frame-guide.md) ("It is worth being equally clear about what FRAME is not…"); [`docs/product/product-definition-frame.md`](./docs/product/product-definition-frame.md) §5 |
| This repository is backend-only | [`docs/product/product-definition-frame.md`](./docs/product/product-definition-frame.md) (scope table); [`docs/product/product-definition-frame-backend.md`](./docs/product/product-definition-frame-backend.md) (Scope) |

**Stability.** This document states *why* the project exists. It is expected to change rarely. Roadmap and current status live in [`README.md`](./README.md) and [`docs/product/product-definition-frame-backend.md`](./docs/product/product-definition-frame-backend.md) — not here.

**Relationship to other root documents** (per [`CLAUDE.md`](./CLAUDE.md) → Document Relationships): `DISCLAIMER.md` defines epistemic commitments · `CLAUDE.md` defines HOW to build · `PURPOSE.md` (this file) defines WHY the project exists · `README.md` defines WHAT it does.
