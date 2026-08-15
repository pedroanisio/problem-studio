---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 (1M context) via Claude Code"
  date: "2026-07-23"
---

# Documentation Index

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

↑ Back to the [root README](../README.md) · Project purpose: [PURPOSE.md](../PURPOSE.md) · Build rules: [CLAUDE.md](../CLAUDE.md)

Every Markdown document under `docs/` is listed below. The **Status** column
reproduces the `status:` value from each file's YAML frontmatter *verbatim*;
`—` means the file declares no `status:` field. Statuses were read from the
files at the time this index was written — the file itself remains the
authority.

---

## Start here

New to FRAME? Read in this order:

1. [PURPOSE.md](../PURPOSE.md) — why the project exists.
2. [frame-guide.md](./frame-guide.md) — the narrative explanation, written to be read start to finish.
3. [product-definition-frame.md](./product-definition-frame.md) — the product-level vision.
4. [product-definition-frame-backend.md](./product-definition-frame-backend.md) — the spec this repository is measured against.

---

## Product & vision

| Document | Description | Status |
|---|---|---|
| [frame-guide.md](./frame-guide.md) | Narrative guide: what FRAME is, the problem it solves, the hypothesis spine, the two laws, and what FRAME explicitly is *not*. Written to be read end to end. | — |
| [product-definition-frame.md](./product-definition-frame.md) | Product-level overview — vision and philosophy. The problem, the solution, the five-phase hypothesis spine, and the product philosophy ("make the invisible visible"). | — |
| [product-definition-frame-backend.md](./product-definition-frame-backend.md) | Backend definition: data model, dedup/semantic engine, RDF/SPARQL, lifecycle and generativeness computation, governance, HTTP API. **The spec this repo is measured against.** | — |
| [product-definition-frame-frontend.md](./product-definition-frame-frontend.md) | Frontend definition: North-Star UX, UI surfaces, dashboards, visualizations, user journeys. **Out of scope for this repository** — kept for reference. | — |
| [product-features-and-tiering.md](./product-features-and-tiering.md) | Capability inventory of what exists today plus a proposed tier matrix. Its own frontmatter warns the tier matrix is a product proposal, not an implemented fact. | `proposal` |

## Architecture & specs

| Document | Description | Status |
|---|---|---|
| [admin-control-plane-api-spec.md](./admin-control-plane-api-spec.md) | Implementation spec for the admin control-plane (tenant) API. Carries an implementation-status section citing the shipping commit and the registered admin routes. | `implemented` |
| [saas-readiness-architecture.md](./saas-readiness-architecture.md) | SaaS operation readiness across the data, deployment, security, and operations views. Began as an architecture deliverable; now the implementation contract for backend SaaS-readiness work. | `critical-path-implemented` |
| [referential-integrity-architecture.md](./referential-integrity-architecture.md) | Phased plan for referential integrity across the FRAME CRUD API — the graph of `*Id` references between entities and how it is enforced. | `accepted` |
| [phase2-reasoning-layer-spec.md](./phase2-reasoning-layer-spec.md) | Phase 2 reasoning layer: turning unstructured research text and curated ontology assertions into *reviewable* reasoning artifacts (candidates and inferences requiring explicit acceptance). | — |
| [frame-sdk-spec.md](./frame-sdk-spec.md) | FRAME SDK architecture specification and drift-guard register. A design proposal — not an implemented surface. | `proposal` |
| [frame-gap-closure-plan.md](./frame-gap-closure-plan.md) | Unified-fixture gap-closure plan: classifies the fixture sections into buckets and addresses the identified gaps. | — |

## Architecture Decision Records

| Document | Description | Status |
|---|---|---|
| [adr/0001-agent-actionable-error-envelope.md](./adr/0001-agent-actionable-error-envelope.md) | ADR-0001 — the agent-actionable error envelope (`ER:*` codes / Invariant C7). | `accepted` |
| [adr/0002-operator-owned-codebase.md](./adr/0002-operator-owned-codebase.md) | ADR-0002 — the repository is **fully operator-owned**; `src/generated` is a historical path name, not a generator-ownership boundary. Also fixes the ownership language all repo docs must use. | `accepted` |
| [adr/0003-claim-transition-matrix.md](./adr/0003-claim-transition-matrix.md) | ADR-0003 — the explicit claim transition relation (v1): `VRF` exits only via refutation/supersession, `RFT` is terminal, all other statuses open; enforced at the write path and served at `GET /frame/vocabulary`. | `accepted` |
| [adr/0004-trial-artifacts-run-parity.md](./adr/0004-trial-artifacts-run-parity.md) | ADR-0004 — computational-run parity: first-class `trial_artifacts` (TRAIL §9.2 + RE-CRT 6.2 receipts), plural `progressMetrics` with confidence intervals, `simulation` model type, agent kinds `tool`/`system`, `trials.parameters`. | `accepted` |
| [adr/0005-resolvable-evidence.md](./adr/0005-resolvable-evidence.md) | ADR-0005 — resolvable evidence: `Quotation.sourceLocator` (doc-ray sentence slices / scrapper captures), `DOC_RAY_URL`/`SCRAPPER_URL` hooks, and `POST /quotations/{id}/resolve` minting GT-4 gate records. | `accepted` |
| [adr/0006-api-evolution-policy.md](./adr/0006-api-evolution-policy.md) | ADR-0006 — API evolution policy: versioned hard cutover for pinned consumers (one version in production, whole-API semver, every break changelogged, ER:* rejection of removed shapes), with the revisit trigger that mandates Version Identifier + Two in Production before any unpinned external integration. | `accepted` |
| [adr/0007-frame-recrt-one-flow.md](./adr/0007-frame-recrt-one-flow.md) | ADR-0007 — FRAME × RE-CRT one flow (FRAME-VISION unification): FRAME is the single method, RE-CRT its structural layer; machine-checked frame-recrt-align bridge; Phase 1 ships clean-slate session dispositions (session-assessments + slate read-model); Phase 2 grounded obstruction triage; Phase 3 enumeration sweep. | `accepted` |
| [adr/0008-grounded-obstruction-triage.md](./adr/0008-grounded-obstruction-triage.md) | ADR-0008 — grounded obstruction triage (ADR-0007 Phase 2): Bypass/OpenBypass severities with the type↔β invariant, bipartite defeats[] edges, and universal barrier-tethered reinstatement (FR:RTY ≅ BlockedButBypassed) in deriveFrontier. | `accepted` |
| [adr/0009-enumeration-sweep.md](./adr/0009-enumeration-sweep.md) | ADR-0009 — the enumeration sweep (ADR-0007 Phase 3): POST /problems/{id}/sweep re-verifies resolvable citations, traverses depends_on, demotes VRF/DRV claims whose justification reaches a refuted/superseded node (system derivation, GT-3-gated, ClaimDemoted events), and records reopenings as contested session dispositions. | `accepted` |
| [adr/0010-vision-fidelity-residuals.md](./adr/0010-vision-fidelity-residuals.md) | ADR-0010 — vision-fidelity residuals: claim validity context (assumptions/validFrom/validUntil), verifier pinning on verifications (RE-CRT manifest-root), opt-in weakest-link sweep cap (fixpoint), stale-defeat flagging, and the brief's contestation block. Closes every deferral recorded in ADRs 0007–0009. | `accepted` |
| [adr/0011-evidence-discipline.md](./adr/0011-evidence-discipline.md) | ADR-0011 — evidence discipline (VISION v2 parity, Batch 1): claim falsifiers with a syntactic anti-restatement gate + sweep lint, evidence strength tiers (witnessed/checked/measured/cited, measured binds environment), the valid→voided evidence lifecycle (voiding demotes to OPN never RFT), negative-result certificates, and citation reading receipts. | `accepted` |
| [adr/0012-justification-sets.md](./adr/0012-justification-sets.md) | ADR-0012 — justification sets (VISION v2 parity, Batch 2): AND-within/OR-across disjunctive justification (46th resource), explicit-overrides-implicit depends_on semantics, set-aware sweep planner with root-traced causes, per-set weakest link, acyclicity through sets, and strengthNow propagation in the slate. | `accepted` |
| [adr/0013-attention-and-scale.md](./adr/0013-attention-and-scale.md) | ADR-0013 — attention & scale (VISION v2 parity, Batch 3): claim criticality + system-set dirty propagation through sets ∪ depends_on, the bounded slate reviewQueue (critical ∪ dirty), the use-forces-disposition gate on justification-set writes, and budgeted resumable sweeps (coverage/frontier; partial never reported as full). | `accepted` |
| [adr/0014-contradiction-merge-and-the-flips.md](./adr/0014-contradiction-merge-and-the-flips.md) | ADR-0014 — Batch 4, v5.0.0: contradiction as an event (contradicts quarantines both parties; scope-repair-first resolution recorded on the edge), problem merge (union by content hash, provenance, conflict checks), and the strictness flips (falsifier required at admission; minStrength gates VRF). The VISION v2 parity program completes. | `accepted` |
| [adr/0015-agent-navigable-error-envelope.md](./adr/0015-agent-navigable-error-envelope.md) | ADR-0015 — the error envelope's machine fields: `law` populated from a published vocabulary, `violations[].rule` as a compiler-enforced stable id, `violations[].allowed[]` for closed target sets (empty = terminal), remediation that tells the truth (`abandon` where no field correction exists, `escalate` for config-gated capabilities), and honest classification of upstream failures as `ER:EXT` with no upstream body in `detail`. Fills the envelope without renumbering it: ADR-0003's 422 is preserved. | `accepted` |
| [adr/0016-epistemic-remediation-vocabulary.md](./adr/0016-epistemic-remediation-vocabulary.md) | ADR-0016 — **breaking (6.0.0)**: six epistemic remediations (`add_evidence`, `record_verification`, `dispose_claim`, `resolve_conflict`, `raise_strength`, `supersede_instead`), each shipped only with a gate that emits it; `create_or_fix_id` gains `resource`/`id`; `Errors.notFound` takes a structured input enforced by the compiler across all 57 sites; an unrouted path returns `abandon`, not a resource to create. Replaces `correct_field` on refusals no field edit can satisfy — the instruction an SDK engine would have looped on. | `accepted` |
| [adr/0017-premise-gate-completeness.md](./adr/0017-premise-gate-completeness.md) | ADR-0017 — **breaking (7.0.0)**: the premise gates cover every path by which a claim becomes a premise. Quarantine becomes unconditional (it sat behind the `frameSessionId != null` guard, so omitting one optional field lifted it) and `depends_on` claim-relationship writes are gated (ADR-0012 already treats those edges as justification, so they were the same act through an ungated endpoint). `contradicts` stays open by design — recording a contradiction is how a quarantine is resolved. | `accepted` |
| [adr/0018-self-service-identity.md](./adr/0018-self-service-identity.md) | ADR-0018 — self-service identity (7.3.0): /auth/register provisions user + personal tenant and mints the standard local bearer; login failures are enumeration-proof; the bearer-only /tenant/* surface manages the acting tenant's model-configs and API keys (secrets stay env-var NAMES; raw key shown once). users is global with a recorded RLS exemption. | `accepted` |
| [adr/0019-guided-demo-sessions.md](./adr/0019-guided-demo-sessions.md) | ADR-0019 — ephemeral demo sessions (7.4.0): POST /demo/sessions clones a seeded template into an isolated, expiring `demo-*` tenant so a guided demo can let visitors WRITE and watch the laws refuse them. Gated by DEMO_MODE (404 when off), capped, rate-limited, key expires. Cloning is FK-ordered with declared-FK identity remapping; event history and integration config never travel. | `accepted` |
| [adr/0020-optimistic-concurrency-contract.md](./adr/0020-optimistic-concurrency-contract.md) | ADR-0020 — optimistic concurrency (7.5.0): the row's `version` IS its ETag. Every read/write returns `ETag`; `PATCH`/`DELETE` accept `If-Match` and apply only at that version (stale -> 409 version_conflict, retryable `reread_retry`; malformed -> 412 precondition_failed; absent -> unconditional, unchanged). Closes two silent defects: the concurrency helpers were fully unit-tested with ZERO call sites, and ResolveQuestion's hand-rolled parser guarded on `Number.isInteger(NaN)` so a malformed header skipped the check entirely. One implementation of the grammar, pinned by an architecture test. Row-scoped only — cross-row gate races are S3. | `accepted` |
| [adr/0021-gate-serialization-and-mandatory-session.md](./adr/0021-gate-serialization-and-mandatory-session.md) | ADR-0021 — **breaking (8.0.0)**: gate serialization + mandatory acting session. A gated write locks its PROBLEM (`SELECT ... FOR UPDATE`) before the gate reads, so two concurrent writes can no longer jointly close a cycle neither closes alone — reproduced against real Postgres, where both previously returned 201. Chose a per-problem lock over SERIALIZABLE: the loser waits and is refused for a nameable reason instead of being aborted into a retry loop. 40001/40P01 now map to version_conflict. `frameSessionId` becomes REQUIRED and PERSISTED on justification sets and depends_on edges (`contradicts` stays ungated); the null-session bypass of use-forces-disposition is gone. Migration is additive+nullable with NO backfill — a NOT NULL would mean inventing provenance for historical rows. | `accepted` |
| [adr/0022-per-session-revalidation-and-derived-trust.md](./adr/0022-per-session-revalidation-and-derived-trust.md) | ADR-0022 — **breaking (9.0.0)**: per-session revalidation + derived agent trust. The sweep cleared dirty problem-wide, so agent A's sweep emptied agent B's review queue with nothing reporting it; each session now carries its own `revalidatedAt` watermark and `claims.dirtiedAt` became monotonic (`claims.dirty` keeps its old meaning, so no other reader changed). Decision D1 resolved: watermark, not per-session rows. The agent assertion counters are DERIVED on read from the agent's claims and refused on write; `trustScore` is reported ABSENT rather than invented, because a score needs a weighting policy and fabricating one would re-create the very defect being removed. | `accepted` |
| [adr/0023-advisory-leases-and-session-feed.md](./adr/0023-advisory-leases-and-session-feed.md) | ADR-0023 — advisory leases + session feed (9.1.0), completing S1-S8. A lease says a session is working on a claim or direction so two agents do not duplicate an expensive search; it is NEVER an authorization boundary — no write path consults it, an expired one is freely reclaimable, and an architecture test fails the build if that negative invariant is ever broken. Refusal (409 ER:LSE) names holder + expiry with retryAfter. The feed is a PULL over the EXISTING outbox, scoped to claims the session disposed, with a keyset cursor that cannot skip same-millisecond events. Adding leases to the RLS proof revealed three tenant-owned tables listed but never seeded — the earlier 'policy too restrictive' reading was wrong; isolation was UNPROVEN, not broken. | `accepted` |

| [adr/0024-law-registry-and-enforcement-telemetry.md](./adr/0024-law-registry-and-enforcement-telemetry.md) | ADR-0024 — law registry + enforcement telemetry (9.2.0), opening the ledger-integrity plan (A1-A2). Fifteen laws existed only as gate functions and scattered `law:` literals, so an agent that received `law: "VISION:methodic-doubt"` had nowhere to resolve it and a 422 never said WHICH law fired. `LAW_REGISTRY` makes them data driving six consumers; `ErrorExtra.law` is typed `LawId`, so an unregistered law is a BUILD error. Served public at GET /frame/laws WITH its coverage gap stated (15 laws, 0 detectors, 0 backstops) — a registry implying coverage it lacks would be the defect this plan removes. `frame_law_refusals_total{law,rule}` + `frame_gated_writes_total{entity,outcome}` are emitted from handleError, the one choke point every refusal crosses. The denominator is per-ENTITY because a write passing five gates cannot say which would have fired; an OCC refusal never reached a gate, so it does not move it. Enforces nothing new — A4-A9 do that. | `accepted` |
| [adr/0025-cloudflare-tunnel-ingress.md](./adr/0025-cloudflare-tunnel-ingress.md) | ADR-0026 — Cloudflare Tunnel ingress for the API, adopting doc-ray's overlay pattern verbatim (token-based `cloudflared` in the compose project, outbound-only, reaching `problem_studio:8080` over the network, routing dashboard-side). Replaces an ad-hoc quick tunnel that had been publishing an anonymous `*.trycloudflare.com` URL for 33 hours in front of an instance still signing bearers with the committed default `AUTH_ACCESS_TOKEN_SECRET` — which mints `ops_admin`, so any caller could drive the whole control plane. Fronts exactly ONE service: scrapper (no `securitySchemes` across 31 endpoints), Fuseki and Postgres are excluded with reasons recorded. `make tunnel-up` gates on `scripts/check-tunnel-safety.mjs`, which refuses on a default/short/unset signing secret or any non-API service published off-loopback, and only WARNS on the API's own port because every business route authenticates — a preflight that grades everything fatal gets disabled. Changes no running service and no runtime behaviour. | `accepted` |

| [adr/0026-audit-completeness-and-conformance-derivation.md](./adr/0026-audit-completeness-and-conformance-derivation.md) | ADR-0026 — audit completeness + conformance derivation (9.3.0), plan steps A3-A4. THE HOLE: the sweep demoted claims VRF->OPN and wrote NOTHING to claim_audit_log — the trail was complete for every change an agent made and empty for every change the system made to itself. Partly structural: the table was born on the LIFECYCLE axis and the sweep moves QUALITY, so VRF->OPN was inexpressible. A sentinel `system` agent was rejected — a derived change indistinguishable from an authored one is an audit trail that is confidently WRONG; `system_actor` is a separate column and a CHECK holds that exactly one actor is named. `claims.write_path` is stamped by a TRIGGER, not a default: an app-level stamp is advisory because a writer that sets its own provenance provides none — a direct INSERT reads 'direct' and cannot launder 'api' (proved on real Postgres). A4's `deriveConformance` is pure and CALLS THE GATES' OWN PREDICATES rather than restating them, because a detector that disagrees with its gate is worse than no detector. **Corrects ADR-0024**: `backstop: false` for all 15 laws was FALSE — three constraints already existed in drizzle/; the field is now `{constraint, scope, note}` and coverage publishes `fullBackstops` (still 0) beside `withBackstop` (3). | `accepted` |

| [adr/0027-reconciliation-and-system-state.md](./adr/0027-reconciliation-and-system-state.md) | ADR-0027 — the reconciliation run + the system-state read model (9.4.0), plan steps A5-A6. 9.3.0 shipped `deriveConformance` with NOTHING CALLING IT — a detector nobody runs is a detector that does not exist. POST /problems/{id}/reconcile runs it, persists each divergence to `conformance_findings`, and acts only under an enforcing posture that requires BOTH a request parameter and the operator's RECONCILE_ENFORCE_ENABLED. An unauthorised `enforce` is REFUSED (422), never downgraded — a 200 reading `acted: 0` would look exactly like a clean ledger. Policy is a pure planner because some states it reasons about cannot be BUILT through the API (the write gate refuses a cycle, which is why a detector exists): demote to OPN never RFT (unsupported is not false), quarantine when the SUPPORT is inadmissible rather than the claim, report a cycle since every member is equally implicated. Findings are CLOSED never deleted and `observedAt` is never bumped — the age is what separates a fresh bug from rot. `conformance_findings` is deliberately NOT a CRUD entity: a client able to delete a finding could erase the evidence of its own divergence. GET /system/state joins rules + ledger + divergence + COVERAGE, so 'no divergence' and 'NOT CHECKED' are distinguishable in one call. Scoped by an explicit tenant predicate, not RLS alone — caught by a test, since pg-mem has no RLS. | `accepted` |

| [adr/0028-parity-guard-and-adversarial-bypass.md](./adr/0028-parity-guard-and-adversarial-bypass.md) | ADR-0028 — the three-way parity guard + the adversarial bypass suite (9.5.0), plan steps A7-A8. The parity rules are PURE FUNCTIONS over a registry, and the suite runs them against TEN deliberately broken registries to prove each rule bites — a static check that cannot fail is the characteristic failure mode of static checks. Nine undetected laws are DECLARED with reasons, checked in both directions so a stale exclusion cannot mask the next gap (that reverse check immediately caught an over-broad exemption written during the step). **The guard found three unaudited epistemic mutations**, one of them introduced by THIS PLAN two releases earlier: reconciliation's quarantine action, added three steps after ADR-0026 closed the identical hole for the sweep. Quarantine gets its own audit axis rather than being squeezed onto lifecycle or quality. A8 writes ELEVEN illegal states in raw SQL against real Postgres — several that no request can produce, since the gate refuses a cycle outright — and asserts each is visible in the finding, the state view, the counter and the audit row; plus the negative, a lawful problem reporting zero while still naming what it cannot check. Known limitation stated: the audit scan is FILE-level, which is how the reconciliation hole slipped past it. | `accepted` |

| [adr/0029-database-backstops-and-scheduled-reconciliation.md](./adr/0029-database-backstops-and-scheduled-reconciliation.md) | ADR-0029 — database backstops + scheduled reconciliation (9.6.0), plan steps A9-A10, THE LAST TWO. Catching is not preventing: a deferred constraint trigger now makes Postgres itself refuse a VRF/DRV claim with no non-voided support and an RFT with nothing contrary, closing three of A8's eleven bypasses outright (those tests are INVERTED, not deleted — a bypass that stopped being possible is the most valuable thing that suite can record). STRICTLY WEAKER than the gate by design: existence only, never grade/strength/verification, because a second authority on evidence written in PL/pgSQL would drift invisibly to TypeScript. DEFERRABLE INITIALLY DEFERRED because every legitimate writer creates the claim before its evidence. **I2 resolved without a toggle**: the check fires only when the status is BECOMING gated, so legacy rows stay writable and a correction is never blocked. A10's worker is off by default, bounded with `skipped` reported, observable, never throws, and CANNOT escalate — it reads the same enforcement switch the route does. `runReconciliation` was extracted so the worker runs exactly what a caller does. Rotation is an in-memory cursor: a `reconciled_at` column was built and REMOVED, and the cost (a restart resumes from the start of the cycle) is stated rather than hidden. | `accepted` |

## Guides & how-tos

| Document | Description | Status |
|---|---|---|
| [reconciliation.md](./reconciliation.md) | Running the detector and reading the result. POST /problems/{id}/reconcile and its two-gate posture (report by default; enforcement needs the OPERATOR's RECONCILE_ENFORCE_ENABLED, and an unauthorised request is REFUSED rather than downgraded), what enforcement does and does not do (OPN never RFT; quarantine when the SUPPORT is inadmissible; a cycle is reported), why findings are closed and never deleted with `observedAt` never bumped, and how to read GET /system/state — in particular how to tell "no divergence" from "NOT CHECKED". | — |
| [ledger-provenance.md](./ledger-provenance.md) | Who changed a claim, and did the row come through the API at all. Reading the two shapes of `claim-audit-log` row (authored = lifecycle axis + agent; system-derived = quality axis + `systemActor` + the causing `law`), the exactly-one-actor invariant held by a database CHECK, `claims.writePath` and why it is a trigger rather than a default, the pure conformance derivation and the nine laws it does NOT decide, and what the three partial database backstops actually hold. | — |
| [howto-run-open-problem-session.md](./howto-run-open-problem-session.md) | End-to-end walkthrough: take one open mathematics problem from zero to a persisted, reportable epistemic record using the full KTree toolchain. Declares `last_verified: 2026-07-22` and pins the tool versions it was verified against. | — |

## Historical

These documents describe work that has already happened. They are kept for
provenance — read them as *history*, not as instructions.

| Document | Description | Status |
|---|---|---|
| [frame-adoption-plan.md](./frame-adoption-plan.md) | The plan for converging `frame_core` onto the FRAME data model (milestones DM-1…DM-7). Self-declared **executed**. Still linked from the root [README](../README.md) as the reference for the FRAME model. | `executed` |
| [frame-core-reconciliation.md](./frame-core-reconciliation.md) | The one-time `frame_core` reconciliation (v2.0.0). Self-declared **"⏳ HISTORICAL (superseded 2026-06-04)"**. **Still load-bearing:** it is linked from the root [README](../README.md) *and* actively enforced by `scripts/check-doc-drift.mjs`, which fails `npm run check:docs` if required phrases go missing. Do not delete or rewrite it casually. | — |

---

## Other assets in this directory

| File | Description |
|---|---|
| `erd.svg` | Rendered entity-relationship diagram of the `frame_core` schema. Not a Markdown document; not covered by the table above. |

---

## Notes for maintainers

- **Status values are not a controlled vocabulary.** The `status:` strings above
  (`implemented`, `executed`, `proposal`, `accepted`, `critical-path-implemented`)
  are whatever each document declares. No schema constrains them and no check
  validates them.
- **Not every document carries a `status:` field.** A `—` in the Status column
  means the field is absent, not that the document is inactive.
- **`frame-guide.md` has no YAML frontmatter at all.** It opens directly with its
  title and carries its epistemic caveat in the opening prose instead.
- **Link integrity is checked.** `npm run check:docs`
  (`scripts/check-doc-drift.mjs`) validates relative links across `README.md`
  and `docs/**/*.md`, among other drift guards. Run it after editing this index.

---

↑ [Root README](../README.md)

- [ledger-integrity-plan.md](./ledger-integrity-plan.md) — enforcement that survives an untrusted writer (NOT STARTED).
