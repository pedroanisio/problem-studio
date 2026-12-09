---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 (1M context) via Claude Code; reorganized by Claude Opus 5.5 via Claude Code"
  date: "2026-12-09"
---

# Documentation Index

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

↑ [Root README](../README.md) · Why: [PURPOSE.md](../PURPOSE.md) · Target state: [FRAME-VISION.md](../FRAME-VISION.md) · Build rules: [CLAUDE.md](../CLAUDE.md) · Contributing: [CONTRIBUTING.md](../CONTRIBUTING.md) · Security: [SECURITY.md](../SECURITY.md) · History: [CHANGELOG.md](../CHANGELOG.md)

Every document under `docs/` is listed here, one line each — the document is the
authority on its own content. **Status** reproduces the file's `status:`
frontmatter verbatim; `—` means it declares none. Everything here answers to
[FRAME-VISION.md](../FRAME-VISION.md): where a document and the vision disagree,
the vision is the standard and the document is the defect.

| Folder | Holds | Kept current? |
|---|---|---|
| [guides/](#guides) | How to use and run the system | yes |
| [reference/](#reference) | What the system is, exhaustively | yes |
| [product/](#product) | What FRAME is for | yes |
| [architecture/](#architecture) | Specifications and architecture plans | per its `status:` |
| [adr/](#architecture-decision-records) | Decisions, one per file | no — records |
| [history/](#history) | Executed plans and one-time records | no — records |
| [audits/](#audits) | Point-in-time assessments | no — records |

Records are kept verbatim apart from link maintenance: a decision or a plan is
evidence of *why* the code is the way it is, and rewriting it to match the
present would erase that.

## New here?

1. [PURPOSE.md](../PURPOSE.md) — why the project exists.
2. [frame-guide.md](./product/frame-guide.md) — the narrative explanation, written to be read start to finish.
3. [http-api.md](./reference/http-api.md) — what the backend serves, and the one contract every client follows.
4. [development.md](./guides/development.md) — running it, testing it, and the CI gates.

---

## Guides

| Document | Description |
|---|---|
| [development.md](./guides/development.md) | Running the stack, schema and migrations, the CI gates and `make` targets, generated artifacts, cleanup tiers. |
| [multi-agent.md](./guides/multi-agent.md) | Many agents on one ledger: `If-Match`/`ETag`, the acting session on premise-bearing writes, per-session review queues, derived agent records, leases and the session feed. |
| [ledger-integrity.md](./guides/ledger-integrity.md) | After the write: the audit log, `writePath`, the conformance derivation, reconciliation, `GET /system/state`, database backstops, provenance lints. |
| [howto-run-open-problem-session.md](./guides/howto-run-open-problem-session.md) | End-to-end: one open mathematics problem from zero to a persisted, reportable record with the KTree toolchain. Declares `last_verified: 2026-07-22`. |
| [resolvable-evidence-e2e.md](./guides/resolvable-evidence-e2e.md) | Live runbook for resolving quotations against doc-ray/scrapper ([ADR-0005](./adr/0005-resolvable-evidence.md)). |

The agent-facing operating guide is the
[frame-problem-solving skill](../.claude/skills/frame-problem-solving/SKILL.md).

## Reference

| Document | Description |
|---|---|
| [http-api.md](./reference/http-api.md) | The HTTP surface: the agent contract, the 46 CRUD resources, every other route group, profiles, events, auth. `GET /openapi.json` remains the complete inventory. |
| [frame-state-machine.md](./reference/frame-state-machine.md) | Every FRAME state set and transition relation, with its enforcement lane. **Generated** by `scripts/generate_state_diagram.py` alongside `.svg`, `.mmd`, `.dot` and `.json` renderings — regenerate, do not edit. |

## Product

| Document | Description | Status |
|---|---|---|
| [frame-guide.md](./product/frame-guide.md) | Narrative guide: the problem FRAME solves, the hypothesis spine, the two laws, and what FRAME is *not*. | — |
| [product-definition-frame.md](./product/product-definition-frame.md) | Product overview: problem, solution, the five-phase spine, product philosophy. | — |
| [product-definition-frame-backend.md](./product/product-definition-frame-backend.md) | Backend definition — **the spec this repository is measured against.** | — |
| [product-definition-frame-frontend.md](./product/product-definition-frame-frontend.md) | Frontend definition. **Out of scope for this repository**; kept for reference. | — |
| [product-features-and-tiering.md](./product/product-features-and-tiering.md) | Capability inventory plus a proposed tier matrix — the matrix is a proposal, not an implemented fact. | `proposal` |

## Architecture

| Document | Description | Status |
|---|---|---|
| [admin-control-plane-api-spec.md](./architecture/admin-control-plane-api-spec.md) | The `ops_admin` tenant control plane. | `implemented` |
| [saas-readiness-architecture.md](./architecture/saas-readiness-architecture.md) | SaaS operation readiness across data, deployment, security and operations; the implementation contract for SaaS work. | `critical-path-implemented` |
| [referential-integrity-architecture.md](./architecture/referential-integrity-architecture.md) | How the graph of `*Id` references between entities is enforced. | `accepted` |
| [phase2-reasoning-layer-spec.md](./architecture/phase2-reasoning-layer-spec.md) | The advisory reasoning layer: extraction candidates and OWL inferences that need explicit acceptance. | — |
| [frame-sdk-spec.md](./architecture/frame-sdk-spec.md) | FRAME SDK architecture and drift-guard register. A design proposal, not an implemented surface. | `proposal` |

## Architecture Decision Records

All 34 are `status: accepted`. Versions are the release that shipped the decision;
[CHANGELOG.md](../CHANGELOG.md) has the per-release detail.

| ADR | Decision |
|---|---|
| [0001](./adr/0001-agent-actionable-error-envelope.md) | Agent-actionable error envelope (`ER:*`, invariant C7) |
| [0002](./adr/0002-operator-owned-codebase.md) | The codebase is operator-owned; `src/generated` is a historical name |
| [0003](./adr/0003-claim-transition-matrix.md) | Explicit claim transition relation |
| [0004](./adr/0004-trial-artifacts-run-parity.md) | Trial artifacts and computational-run parity |
| [0005](./adr/0005-resolvable-evidence.md) | Resolvable evidence — doc-ray / scrapper source locators |
| [0006](./adr/0006-api-evolution-policy.md) | API evolution — versioned hard cutover for pinned consumers |
| [0007](./adr/0007-frame-recrt-one-flow.md) | FRAME × RE-CRT — one flow |
| [0008](./adr/0008-grounded-obstruction-triage.md) | Grounded obstruction triage |
| [0009](./adr/0009-enumeration-sweep.md) | The enumeration sweep |
| [0010](./adr/0010-vision-fidelity-residuals.md) | Vision-fidelity residuals |
| [0011](./adr/0011-evidence-discipline.md) | Evidence discipline — falsifiers, strength tiers, voiding |
| [0012](./adr/0012-justification-sets.md) | Justification sets |
| [0013](./adr/0013-attention-and-scale.md) | Attention and scale — bounded review, use forces disposition |
| [0014](./adr/0014-contradiction-merge-and-the-flips.md) | Contradiction, merge, and the strictness flips (5.0.0) |
| [0015](./adr/0015-agent-navigable-error-envelope.md) | Agent-navigable error envelope — `law`, rule ids, allowed targets |
| [0016](./adr/0016-epistemic-remediation-vocabulary.md) | Epistemic remediation vocabulary (**breaking**, 6.0.0) |
| [0017](./adr/0017-premise-gate-completeness.md) | Premise gate completeness (**breaking**, 7.0.0) |
| [0018](./adr/0018-self-service-identity.md) | Self-service identity and tenant settings (7.3.0) |
| [0019](./adr/0019-guided-demo-sessions.md) | Ephemeral demo sessions (7.4.0) |
| [0020](./adr/0020-optimistic-concurrency-contract.md) | Optimistic concurrency — the row version is the ETag (7.5.0) |
| [0021](./adr/0021-gate-serialization-and-mandatory-session.md) | Gate serialization and the mandatory acting session (**breaking**, 8.0.0) |
| [0022](./adr/0022-per-session-revalidation-and-derived-trust.md) | Per-session revalidation and derived agent trust (**breaking**, 9.0.0) |
| [0023](./adr/0023-advisory-leases-and-session-feed.md) | Advisory work leases and the session feed (9.1.0) |
| [0024](./adr/0024-law-registry-and-enforcement-telemetry.md) | The law registry and enforcement telemetry (9.2.0) |
| [0025](./adr/0025-cloudflare-tunnel-ingress.md) | Cloudflare Tunnel ingress and the exposure preflight |
| [0026](./adr/0026-audit-completeness-and-conformance-derivation.md) | Audit completeness, write-path provenance, the conformance derivation (9.3.0) |
| [0027](./adr/0027-reconciliation-and-system-state.md) | The reconciliation run and the system-state read model (9.4.0) |
| [0028](./adr/0028-parity-guard-and-adversarial-bypass.md) | The three-way parity guard and the adversarial bypass suite (9.5.0) |
| [0029](./adr/0029-database-backstops-and-scheduled-reconciliation.md) | Database backstops and scheduled reconciliation (9.6.0) |
| [0030](./adr/0030-solved-directions-on-the-frontier.md) | Solved directions on the frontier (9.7.0) |
| [0031](./adr/0031-guards-that-run.md) | Guards that run (9.8.0) |
| [0032](./adr/0032-contracts-that-cannot-drift-quietly.md) | Contracts that cannot drift quietly (9.9.0) |
| [0033](./adr/0033-execution-provenance.md) | Execution provenance — linking evidence to the run that produced it (9.10.0) |
| [0034](./adr/0034-shapes-numbers-and-surfaces.md) | Shapes, numbers and surfaces (9.11.0) |
| [0035](./adr/0035-verdict-bound-to-the-evidence-graph.md) | The verdict is bound to the evidence graph: clauses read through their claims, a canaried GT-3, a gate-bounded confidence band, and strength capped at its evidence type (Unreleased) |

`npm run check:docs` fails if an ADR file is missing from this table, if two
files claim one number, or if any document or source file cites an ADR number no
file carries.

## History

Executed plans and one-time records. Read them as history, not instructions.

| Document | Description | Status |
|---|---|---|
| [frame-adoption-plan.md](./history/frame-adoption-plan.md) | Converging `frame_core` onto the FRAME data model (DM-1…DM-7); still the best description of the 2-D claim state. | `executed` |
| [frame-core-reconciliation.md](./history/frame-core-reconciliation.md) | The one-time `frame_core` reconciliation (v2.0.0). **Load-bearing:** `npm run check:docs` requires phrases in it, and it holds the migration-baseline reset instructions. | — |
| [frame-gap-closure-plan.md](./history/frame-gap-closure-plan.md) | Unified-fixture gap closure; banner: executed 2026-06-08. | — |
| [multi-agent-readiness-plan.md](./history/multi-agent-readiness-plan.md) | S1–S8: concurrency, sessions, review queues, leases (ADRs 0020–0023); banner: complete. | — |
| [ledger-integrity-plan.md](./history/ledger-integrity-plan.md) | A1–A10: law registry through database backstops (ADRs 0024, 0026–0029); banner: complete. | — |

## Audits

| Document | Description |
|---|---|
| [SURFACE_GAP_AUDIT.md](./audits/SURFACE_GAP_AUDIT.md) | Surface-gap audit at `6af8fde` (2026-08-13) with its remediation record. Findings §4.1–§4.5 are cited from source, tests and ADR-0003. |
| [BEST_PRACTICES_ALIGNMENT.md](./audits/BEST_PRACTICES_ALIGNMENT.md) | Best-practices alignment (2026-08-13) with its remediation record. Findings M1–M3, D1–D2 are cited from source, tests, CI and ADR-0006. |

---

## Outside `docs/`

| Where | What |
|---|---|
| [static/refs/human-readable/README.md](../static/refs/human-readable/README.md) | Vendored TRAIL, EPCL, BCP-VOCAB and RE-CRT specifications, plus the FRAME vocabulary and method the ADRs cite by section. **Frozen mirrors** — editing one to match this repository would fabricate a citation; FRAME extends them additively, and the `gen:frame-*-align` bridges declare every divergence. No upstream URL or hash is pinned, so treat a citation into them as "as vendored". |
| [scripts/README.md](../scripts/README.md) | The Python problem-authoring and seeding CLIs. |
| [.claude/skills/frame-problem-solving/SKILL.md](../.claude/skills/frame-problem-solving/SKILL.md) | The agent operating guide, with four on-demand files under [references/](../.claude/skills/frame-problem-solving/references/). Its names are drift-checked against the server, and its requests and recipes are executed against the write path. |
