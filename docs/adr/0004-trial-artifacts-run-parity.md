---
title: "ADR-0004: Trial Artifacts & Computational-Run Parity"
status: accepted
date: "2026-08-13"
deciders: ["FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
    Standards and citations are given in good faith; verify them independently.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-13"
---

# ADR-0004: Trial Artifacts & Computational-Run Parity

> **Disclaimer.** Nothing here should be taken for granted. Statements not backed
> by a verifiable reference or a real logical definition may be erroneous.
> Standards are cited in good faith; verify independently.

| | |
|---|---|
| **Status** | Accepted (2026-08-13) |
| **Date** | 2026-08-13 |
| **Vocabulary** | TRAIL §9 (`trail:Artifact`), §A5 (`progressMetric`); `AR:*` artifact types |
| **Design sources** | `static/refs/schemas/trail.ttl` §9.2; RE-CRT 6.2 `recrt:EvidenceBundle` (evidence-gate receipts); W3C PROV (`prov:Entity`), SPDX `Checksum` |
| **Related** | ADR-0001 (`ER:*` envelope), `docs/history/frame-core-reconciliation.md` |
| **Scope** | frame_core schema + CRUD API; consumed by the MOSAIC publisher (business-simulator) and any TL:CAS/TL:SAT gate computation |

---

## 1. Context

FRAME records **that** a computation happened (trials, gate records) and **what
it means** (outcomes, insights, verdicts) — but has no slot for **what it
measured**. Every write path is `.strict()` Zod except `formal_models.payload`;
`execution.progressMetric` holds exactly one scalar; `residue.artifacts` entries
are `{type, description}` strings. A discrete-event simulation run (MOSAIC)
produces metrics with confidence intervals, per-design-point summaries, and
reproducibility inputs — none of which round-trip into frame_core today. The
same gap applies to any TL:CAS/TL:SAT computation whose output is data rather
than prose.

The reference layer already specifies most of the missing model surface:

- `trail.ttl` §9.2 models `trail:Artifact` as a first-class class with
  `artifactType` (`AR:DAT` data, `AR:CMP` computation, …), `artifactLocation`,
  and `artifactVerified` — the wire schema flattened it to inline strings.
- `frame-schema.ts` `Agent.kind` is `["human","ai","tool","system"]`; the wire
  enum narrowed it to `["human","ai_model"]`.
- RE-CRT 6.2 (`re-crt.ttl`) specifies the **receipt** discipline for verified
  computation: a content-addressed `EvidenceBundle` (`manifestRoot` — a Merkle
  root over file contents, deliberately not an archive digest; `bundlePath`;
  `bundleDigest`) with a mandatory gate: no node may claim checked status
  without a receipt. It "certifies integrity and completeness, NOT
  correctness".

## 2. Decision

**D1 — `trial_artifacts` becomes a first-class entity** (converging to
`trail:Artifact`, generalized beyond residue): `id, tenantId, problemId,
trialId` (STRICT, cascade), `kind` (`AR:*` enum), `description`, `mediaType`,
`content` (jsonb, inline structured payloads) **or** `bundlePath` (external
location) — at least one required — plus the RE-CRT-6.2-style integrity fields
`manifestRoot`, `bundleDigest`, and `verified`. Registered through the uniform
CRUD factory (`/trial-artifacts`). `residue.artifacts` keeps its TRAIL shape
(inline `{type, description}`) for prose residue; rows that carry data belong
in `trial_artifacts`.

**D2 — Evidence gate (domain law).** `artifactIntegrityErrors`: an artifact
with `verified: true` MUST carry `manifestRoot` or (`content` and
`bundleDigest`). This is the FRAME analogue of RE-CRT 6.2's
`EvidenceGateShape`; per PALS's Law a "verified computation" claim with no
integrity-checked data behind it is an architectural omission.

**D3 — `execution.progressMetric` → `progressMetrics[]`**, each
`{label, value, unit?, direction, target?, isExact, interval?: {lo, hi,
confidence}}`. The `interval` field is new reference surface: EPCL ties
`isExact: false` to `E:CMP`-partial evidence but has no way to state a
confidence interval, and CIs are the point of replicated stochastic runs.
Replaces the singular (no compatibility alias, per the change policy); the
migration rewrites existing rows.

**D4 — `formal_model_type` gains `'simulation'`** — an executable model whose
`payload` (already open by design: "content round-trips … before the full
layer is implemented") carries the model source. UIs key panels on the type
instead of sniffing payloads.

**D5 — `agent_type` gains `'tool'` and `'system'`** — closing a pre-existing
convergence gap with `frame-schema.ts` (logged in
`frame-core-reconciliation.md`). The `ai_model` → `ai` rename is a separate
reconciliation question and is **not** decided here.

**D6 — `trials.parameters` (jsonb, nullable)** — the parameter point a trial
executed (e.g. sweep overrides + seed). With the existing `parent` field this
makes experiment designs first-class: parent trial = the invocation, one child
trial per design point.

## 3. Parity contract (what this locks)

- **P1 Record parity** — a publisher's summary reconstructs canonical-byte-
  equal from stored rows alone (`formal-models` + `trials` + `trial-artifacts`).
- **P2 Contract parity** — publisher payloads validate against the pinned
  OpenAPI spec (frame-sdk `spec-sync`; consumers' pinned-contract tests).
- **P3 Replay parity** — the `AR:CMP` receipt (source hash, seeds, engine
  version, horizon) suffices to re-execute and reproduce the identical
  summary for a deterministic engine.

Enforcement chain: this repo (`vitest`, `check:db-generate`,
`check:frame-*-align`, `check:docs`) → frame-sdk (`spec-sync --check`,
`drift-check`, `verify`) → consumers (pinned-contract + parity + replay
tests in business-simulator).

## 4. Consequences

- Additive: new table + two enum values + one nullable column. Breaking: the
  `progressMetrics` write shape (strictness-preserving rename; data migration
  included). Spec `info.version` bumps 1.0.0 → 1.1.0.
- Trial write order is unchanged (trial first, artifacts after); the evidence
  gate is therefore enforced on the **artifact** write, and "trial claims
  `E:CMP`/`VRF` but has no artifact" remains a detectable query, asserted by
  consumer parity tests rather than a write-order constraint.
- Blob discipline: `content` is for structured JSON at API-body scale;
  file-shaped or large outputs stay external via `bundlePath` +
  `manifestRoot`. Oversized inline content is refused loudly by the normal
  body limit, never truncated.
