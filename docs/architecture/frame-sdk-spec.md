---
title: "FRAME SDK — Architecture Specification & Drift-Guard Register"
author: Claude (Anthropic), under the system-architect skill
date: "2026-06-06"
disclaimer: |
  Nothing in this document should be taken for granted. Any statement,
  premise, or citation not backed by a verifiable reference or a real
  logical definition may be invalid, erroneous, or a hallucination.
  References are cited in good faith; the reader is expected to verify
  them independently. ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will
  always produce some form of error; absence of output verification is a
  design defect, not a runtime bug. This document is itself an untrusted
  surface until checked against the code it cites.
status: proposal
---

# FRAME SDK — Architecture Specification & Drift-Guard Register

> **Refresh log (2026-06-06).** Updated against the working tree at `364b67d`:
> (a) the SDK-internal decision records were re-scoped `ADR-000N → SDK-ADR-N` to
> stop colliding with the repo's `docs/adr/` registry ([0001](../adr/0001-agent-actionable-error-envelope.md),
> [0002](../adr/0002-operator-owned-codebase.md)); (b) corrected F4 — `/openapi.json`
> is a **static literal mutated at boot**, not codegen-from-Zod (new F7); (c) added
> F7 (`static/refs/schemas/frame-schema.ts` is imported by nothing in `src/`) and F8
> (controlled-vocabulary code families are jsonb + app-validated, invisible to
> OpenAPI enums); (d) added the **B6 `BreakthroughClassification`** entity (BCP-VOCAB)
> to the method layer and VL preflight; (e) added drift seam **S9** and cross-linked
> the drift-risk-map analysis (generated artifact, not committed). Entity count corrected ~45 → **43**.

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

## 0. Scope, decisions, and what this document is

This is an **architecture specification** for a client SDK over the FRAME (`frame_core`)
backend, in **two language targets — TypeScript/Node and Python** — that exposes the
**full method layer** (not just the API), distributed as **separately published packages**.
Those three choices are operator-confirmed inputs, not open questions.

This is *not* implementation. Per the system-architect discipline, the deliverables here
are **constraints, interfaces, decisions, and trade-off justifications** — above all, a
**Drift-Guard Register** (§7), because drift is the dominant risk this architecture must
defend against and the operator asked for it explicitly.

**View presented (ISO/IEC/IEEE 42010):** primarily the *module/decomposition* and
*distribution* views, with a dedicated *consistency/drift* viewpoint that this system
needs more than most.

### 0.1 Grounded findings that shape the design (verify independently)

| # | Finding | Evidence | Consequence |
|---|---|---|---|
| F1 | The canonical derivations the server **runs** live in `src/domain/frame-core.ts` (`deriveFrontier`, `frameConfidenceFromClauses`, `monitorWatches`). | [src/domain/frame-core.ts:289,484,569](../../src/domain/frame-core.ts); imported by [src/application/frontier.ts:12](../../src/application/frontier.ts#L12) | The SDK's reference derivation source is `frame-core.ts`, **not** the ref doc. |
| F2 | `static/refs/schemas/frame-derive.ts` is a **second copy** of the same derivation logic. | [static/refs/schemas/frame-derive.ts](../../static/refs/schemas/frame-derive.ts) vs F1 | A drift seam **exists today** (S2). The SDK must not add a third copy. |
| F3 | The Python migrator **refuses to re-implement** derivation/validation; it replays through CRUD and lets the server's domain laws derive, citing PALS's Law. | [scripts/load_unified_fixture.py:1-40](../../scripts/load_unified_fixture.py) | The project has already chosen *delegate, never port* for Python. SDK-ADR-2 follows that precedent. |
| F4 | OpenAPI 3.1 is served at `GET /openapi.json`, but `src/generated/openapi.ts` is a **static checked-in object literal** that `register.ts` **mutates at boot** — CRUD entity paths + component schemas are *injected at runtime* (`injectOpenApi`/`registerComponentSchemas`), not codegen'd from Zod. | [src/application/crud/register.ts:232-309](../../src/application/crud/register.ts#L232); `npm run build` = `tsc` only (no generator) | The contract snapshot for SDK codegen **must be captured from the running server** (after boot injection), not from the static `openapi.ts` file, which is incomplete by design. Corrects the earlier "generated from Zod" framing. |
| F5 | The error envelope is a **machine contract** (RFC 9457 + FRAME extensions): branch on `code`, act on `remediation.action`, retry iff `retryable`. The taxonomy is registry-projected (`ERROR_REGISTRY`) with drift tests. | [frame-vocabulary.md §12](../../static/refs/human-readable/frame-vocabulary.md); [src/generated/errors.ts](../../src/generated/errors.ts); [docs/adr/0001](../adr/0001-agent-actionable-error-envelope.md) | A typed **remediation engine** is the SDK's highest-value layer (§5.2). |
| F6 | Server package is `problem_studio@1.0.0`, ESM, no `exports` map. | [package.json](../../package.json) | To publish a shared core, an `exports` entry and an extracted package are prerequisites (SDK-ADR-4). |
| F7 | `static/refs/schemas/frame-schema.ts` (the declared "convergence target") is **imported by nothing in `src/`** — it is a reference contract, not the runtime. The Zod the server actually validates against lives in [src/application/crud/entities.ts](../../src/application/crud/entities.ts), built from Drizzle `pgEnum.enumValues` ([ADR-0002, operator-owned](../adr/0002-operator-owned-codebase.md)). | grep: `frame-schema` appears only in comments under `src/`; `db/schema.ts` is canonical (repo ADR-0002) | The `@frame/core` extraction target is `db/schema.ts` + `entities.ts` + `frame-core.ts` — **not** `frame-schema.ts`. `frame-schema.ts` is itself an unguarded copy (drift-risk-map #2, CRITICAL) and must not be treated as the SDK's source. |
| F8 | The controlled-vocabulary **code families** — breakthrough operators (`SBO`/`GBO`), decomposition rules (`LDR`/`GEN`), and the new BCP-VOCAB families (`CL:*`, `NQ:*`, assignment statuses, `MBC-*`) — are **stored as jsonb and validated only at the app layer** (`z.enum` over `frame-core.ts` constants), *not* as Postgres `pgEnum`s. | [src/domain/frame-core.ts:73-99](../../src/domain/frame-core.ts#L73); jsonb columns in [src/generated/db/schema.ts](../../src/generated/db/schema.ts) | OpenAPI codegen types these as **free strings** (no enum component) → the SDK loses them unless it sources them from `@frame/core`. New drift seam **S9**; also unguarded server-side (drift-risk-map #1, CRITICAL). |

> RFC 9457 = *Problem Details for HTTP APIs* (IETF, 2023). ISO/IEC/IEEE 42010 = *Systems and software engineering — Architecture description* (2011/2022). Both should be verified by the reader.

---

## 1. Problem restatement

Build two client libraries that let a caller — frequently an **LLM agent** — drive FRAME
correctly: create and read the **43** flat CRUD resources (now including the BCP-VOCAB
`BreakthroughClassification` — B6 — that classifies an executed attack), call the ~12
non-CRUD endpoints, recover deterministically from the `ER:*` error envelope, and run
FRAME's *method* (the
§3 attempt protocol, the Verification Law, the derived frontier/confidence, the living
monitor, resumption discipline) — **without any of these surfaces silently drifting** from
the server they mirror or from each other across two languages.

The naïve approach (run `openapi-typescript` / `openapi-python-client`, ship the stubs) is
rejected: it captures the data shapes but **none** of (a) the remediation contract (F5),
(b) the canonical derivations (F1), or (c) the Verification-Law invariants — and it offers
no defense against the drift seams that a two-language, full-method SDK opens (§7).

---

## 2. Stakeholders & concerns (42010)

| Stakeholder | Primary concern | Defended by |
|---|---|---|
| **AI agent author** (largest consumer) | Deterministic write/recover loop; the SDK won't let it emit an invalid claim; method helpers it can't easily get wrong | Remediation engine (§5.2), VL preflight (§5.4), method layer (§5.5) |
| **Human SDK developer** | Faithful types, ergonomic resources, honest errors | Codegen from OpenAPI (§4), typed `ER:*` classes |
| **Backend maintainer** | The SDK must not become a second source of truth that contradicts the server | Single-core extraction (SDK-ADR-4), drift register (§7) |
| **Release/operator** | Versioned compatibility; loud failure on contract mismatch, not silent corruption | Runtime version guard (SDK-ADR-5), CI freshness gates (§7) |
| **Safety / verification owner** | PALS's Law holds at the SDK boundary (the SDK is where an untrusted producer enters) | VL preflight, evidence-grade checks, no-LLM-in-trusted-path |

*Concern without a stakeholder gets dropped:* the **drift between TS and Python method
logic** has no natural owner — neither language team feels it — so §7 assigns it an
explicit CI owner (the conformance corpus). This is the concern most likely to rot.

---

## 3. Quality attributes in tension

| Attribute | Pull | Counter-pull |
|---|---|---|
| **Fidelity** (SDK ≡ server) | Reuse one source; delegate computation to the server's impl | Offline capability, ergonomics, language-idiomatic types |
| **Modifiability** | Codegen everything so a contract bump is one command | Hand-written method helpers carry judgment codegen can't |
| **Operability / determinism** | Auto-remediation, retries | Hidden retries mask real failures; must be opt-in and bounded |
| **Portability** (TS + Python) | Language-neutral OpenAPI source | The *method* logic (derivations/invariants) has no OpenAPI representation → must be sourced some other single way |
| **Cost to change** | One core, many consumers | Two published packages + a contract package = 3 release trains |

The central tension: **portability vs. fidelity for the method layer.** Data shapes have a
neutral source (OpenAPI). The derivations and invariants do **not** — they are TypeScript
functions. Resolving that without recreating drift is the whole architecture (SDK-ADR-2).

---

## 4. Module & distribution view

```mermaid
graph TD
  subgraph server["frame_core backend (problem_studio)"]
    CORE["@frame/core (extracted)\nframe-core.ts: enums, derivations,\ninvariants, frame-schema Zod"]
    SRV["Fastify app\n/openapi.json · /healthz · CRUD · non-CRUD"]
    CORE --> SRV
  end

  subgraph contract["frame-contract (published, language-neutral)"]
    OAS["openapi.json (pinned snapshot)"]
    VEC["vectors/ (golden derive+invariant I/O)"]
    FIX["fixtures/ (H(668) round-trip)"]
  end

  subgraph ts["@frame/sdk-ts (published)"]
    TT["transport · errors(ER:*) · remediation"]
    TR["resources/ (codegen from OAS)"]
    TE["endpoints/ (non-CRUD, typed)"]
    TD["derive+invariants = re-export of @frame/core"]
    TW["workflow/ (full method layer)"]
  end

  subgraph py["frame-sdk (Python, published)"]
    PT["transport · errors · remediation (ported)"]
    PR["resources/ (codegen from OAS)"]
    PE["endpoints/"]
    PD["derive+invariants = DELEGATED to @frame/core (SDK-ADR-2)"]
    PW["workflow/"]
  end

  CORE -. "extract & publish" .-> contract
  SRV  -. "snapshot /openapi.json" .-> OAS
  CORE -. "emit golden vectors" .-> VEC
  OAS --> TR
  OAS --> PR
  CORE --> TD
  CORE -. "subprocess / embedded JS / server endpoint" .-> PD
  VEC -. "CI conformance gate" .-> PD
```

**Three release trains, one source of truth.** `@frame/core` is extracted from
`src/domain/frame-core.ts` and `frame-schema.ts` and consumed by the server, the TS SDK
(as a direct dependency — zero copy), and the Python SDK (by *delegation*, not copy).
`frame-contract` is a *generated artifact* of `@frame/core` + the running server, never
hand-authored.

---

## 5. SDK surface (both languages, unless noted)

### 5.1 Transport
Single HTTP chokepoint: base URL, Bearer token (JWKS-issued or local-HMAC dev token),
`Idempotency-Key` injection, timeouts, JSON (de)serialization. No business logic.

### 5.2 Error & remediation engine — the differentiator
`ER:*` envelope → typed error classes (`FrameValidationError`, `FrameReferenceError`,
`FrameVersionConflict`, …), each carrying `violations[]`, `remediation`, `retryable`,
`retryAfter`, `law`. An **opt-in, bounded** auto-remediation loop implements exactly the
vocabulary §12 contract — *branch on `code`, act on `remediation.action`, retry iff
`retryable`*:

| `code` | action | SDK behavior |
|---|---|---|
| `ER:REF` | `create_referent` | POST the named referent, then retry the original write |
| `ER:VER` | `reread_retry` | GET current, reapply patch onto new `version`, resubmit |
| `ER:RATE` | `wait_retry` | sleep `retryAfter`, resubmit |
| `ER:DUP` | `use_existing` | surface `remediation.id`; **never** auto-recreate |
| `ER:VAL` | `correct_field` | throw typed with `violations[]`; no auto-retry |
| `ER:VAL` | `abandon` | throw typed and **do not** offer a field fix — no correction can satisfy the rule (a cycle, a terminal void) |
| `ER:EXT` | `backoff_retry` | bounded exponential backoff; the upstream service and status are in `detail`, never its body |
| `ER:NIMP` | `abandon` | unsupported here — stop pursuing the capability |
| `ER:NIMP` | `escalate` | **configurable, not absent** — surface to the operator; do not treat as permanently unavailable |
| `ER:FBD` | `escalate` | throw typed; `retryable:false` — no auto-retry |
| `ER:NFD` | `create_or_fix_id` | `remediation.resource`/`.id` name the absent resource; create it or correct that id |
| `ER:NFD` | `abandon` | the path matches no route — there is nothing to create |

**Epistemic remediations (ADR-0016).** Six actions describe a FRAME move rather
than a field edit. They arrive as `ER:VAL`/422, and **none can be satisfied by
resubmitting a corrected field** — an engine that treats them as `correct_field`
loops forever:

| action | engine behavior |
|---|---|
| `add_evidence` | POST `/evidence` for `claimId` with an `evidenceType` from `acceptableEvidenceTypes`, then replay the original write |
| `record_verification` | POST `/verifications` for `claimId` with `result: true`, then replay |
| `dispose_claim` | record `disposition` for each of `claimIds` in `frameSessionId`, then replay |
| `resolve_conflict` | surface to the caller — resolving a contradiction is a judgement (scope repair vs supersession vs refutation) and must **never** be automated |
| `raise_strength` | surface: acquiring stronger evidence is not a mechanical retry |
| `supersede_instead` | surface: superseding `claimId` authors a new claim; the SDK must not invent one |

**Which writes can raise these (ADR-0017).** `resolve_conflict` and
`dispose_claim` are no longer confined to `/justification-sets`: a
`POST`/`PATCH` on `/claim-relationships` with `type: "depends_on"` passes the
same premise gates, because ADR-0012 makes those edges an implicit justification
set. An SDK's claim-graph helpers must therefore expect an epistemic refusal from
relationship writes too, and may pass the transient `frameSessionId` on such a
write to opt into the session-relative disposition check. Quarantine needs no
such declaration — it is checked unconditionally.

Only the first three are candidates for the bounded auto-remediation loop, and
even those are opt-in. The last three are **terminal for the engine**: they are
reported to the caller with the typed error. Auto-resolving a contradiction or
minting a superseding claim would be the SDK fabricating epistemic content —
precisely what the Verification Law exists to prevent.

A worked two-step walk (the loop's canonical case): a `VRF` write on a bare
claim returns `add_evidence`; after the evidence row it returns
`record_verification`; after the verification row it succeeds. The engine
reaches `VRF` deterministically without reading one word of `detail`.

Note that `code` alone no longer determines the SDK's behaviour: `ER:VAL` now
carries eight distinct actions and `ER:NFD` and `ER:NIMP` two each. **Dispatch on `remediation.action`,
using `code` for the typed class** — an engine that switches on `code` will
offer a field correction for a circular justification, which cannot be corrected.

**Per-violation fields the engine must use (ADR-0015):**

| field | use |
|---|---|
| `violations[].rule` | stable constraint id (`claim-transition-matrix`, `claim-dag-acyclic`, `falsifier-admission`, …). The branch key for rule-specific handling. Never `"domain-rule"`. |
| `violations[].allowed[]` | the legal target values for a closed-set rule. **Empty array = terminal**: no target is reachable, so a "pick another target" retry must not be attempted. |
| `law` | the governing FRAME invariant (`C2`, `C5`, `ADR-0003:claim-transition-matrix`, `VISION:methodic-doubt`, …). Use for diagnostics and for method-layer preflight (§5.4); the vocabulary is published in frame-vocabulary §12. |

The claim transition matrix is the worked example: a refused demotion arrives as
`ER:VAL` + `law: "ADR-0003:claim-transition-matrix"` + `violations[0].allowed:
["VRF","RFT"]`. The engine can pick a legal target without a second call to
`GET /frame/vocabulary` — and must treat `allowed: []` as "stop", not "retry".

`detail`/`title` are never parsed for control flow. `detail` is a one-line human
summary; it never contains serialized structure (that is `violations[]`) and never
contains an upstream service's response body. Determinism of this engine is itself a
quality-attribute scenario (§6.3) and a drift seam (S5).

### 5.3 Resources (CRUD) — codegen
43 entities × 5 ops, generated from the `frame-contract` OpenAPI snapshot. Each create/
update validates input *before the wire* against the contract schema (TS: Zod from
`@frame/core`; Python: generated pydantic models). **Caveat (F8):** the jsonb-embedded
code families (operators, `CL:*`, `NQ:*`, `MBC-*`, assignment statuses) are typed as free
strings by OpenAPI codegen — the SDK must enforce their legal value sets and the cross-field
gating rules from `@frame/core` at §5.4 preflight, exactly as it does the other invariants.

### 5.4 Verification-Law preflight
The SDK is the boundary an untrusted producer (human or LLM) crosses (PALS's Law). Before a
write it runs the canonical invariants from `@frame/core` — `assertClaimEvidenceConsistency`,
`assertClaimDagAcyclic`, `isLegalClaimState`, `assertStableAtSessionBoundary`,
`problemVerdictErrors`, and `breakthroughClassificationErrors` (the BCP-VOCAB gate: one `SBO`
primary for a qualifying breakthrough, `GBO`-only generative, the MBC bar ⇔ `nqCode`) — so a
`VRF` claim with no `{E:PRF,E:CMP,E:ENM,E:REF}` evidence, or a `BreakthroughClassification`
that violates the MBC gate, is rejected locally with the same law the server would cite, not
after a round-trip. Preflight is *advisory and identical to* the
server check (same code), never a *substitute* for it.

**v2.0.0 additions (CHANGELOG 2026-08-13 — the preflight set grew; an SDK that skips these
will hit 422s it cannot explain):**

- `claimTransitionErrors` (ADR-0003): the explicit transition relation — on the active phase
  `VRF` exits only to `VRF`/`RFT`; `RFT` never changes status (corrections are new claims);
  supersession (phase → `SUP`) is the escape hatch. Live matrix:
  `GET /frame/vocabulary` → `transitions.claim_quality_status`.
- `assertClaimVerificationConsistency`: `VRF` additionally requires ≥1 **Verification** row
  with `result=true` — evidence alone never reaches `VRF` (`Evidence → Verification → VRF`).
  A writer upgrading a claim must `POST /verifications` first (see
  `scripts/load_unified_fixture.py` for the canonical sequencing).
- `problemVerdictErrors` gained `gt3Present`: `V:SOL` requires an auditable `GT-3`
  `GateRecord` (frame-method §3.1) on every path — clause recompute, direct PATCH, and watch
  effects alike. `deriveProblemVerdictFromClauses(clauses, currentVerdict?, gt3Present?)`
  fails closed.
- `POST /observations` now **fires** the watch server-side and returns a `firing` summary
  (`triggered`, `watchStatus`, `applied[]`, `rejected[]`); `GateRecord` carries an optional
  `trialId` (the `Trial → hasGateRecord` edge). The SDK surfaces both rather than
  re-deriving.

### 5.5 Method layer (the "full method" deliverable)
| Component | Encodes | Source |
|---|---|---|
| **Session runner** | §3 attempt protocol: Formalize→Scan→Attempt→Verdict; emits `GateRecord`s at GT-1..5; enforces "`TO:FAL` ⇒ ≥1 insight + failureMode" | frame-method §3, frame-schema `TrialCreate` |
| **Frontier drift report** | server-derived `/problems/{id}/frontier` vs locally-derived `deriveFrontier` — *the divergence is the finding* | `@frame/core` (F1) |
| **Confidence/verdict view** | `frameConfidenceFromClauses` over verdict-critical clauses | `@frame/core` |
| **Living-monitor eval** | `monitorWatches`; weak evidence (`E:HEU`/`E:NIL`) fires nothing. Since v2.0.0 the server fires the watch on `POST /observations` (atomic deltas + `WatchTriggered` event); the local eval remains the drift cross-check, mirroring the frontier pattern | `@frame/core` |
| **Resumption guard** | a resuming caller must read the `Resumption` brief and refuse strategies isomorphic to an `FR:DED` one | frame-method §3.4 |
| **Structural-scan helper** | persist the *forward* BCP operator scan (`sTuple`, assessments, ranked candidates) | `frame-core` enums + `StructuralScanCreate` shape |
| **Breakthrough classification helper** (B6) | classify an *executed* attack (`Trial`) by the structural move it embodied — primary `SBO`, secondary/generative, the `MBC-*` gate, `NQ:*` for non-breakthroughs; defeasible (status + changelog) | `frame-core` `breakthroughClassificationErrors` + `BreakthroughClassificationCreate` shape |

### 5.6 Non-CRUD endpoints (typed, hand-written)
`frontier`, `generativeness`, `metrics`, `brief`, `reasoning.extract/infer` + `resolve`,
`bibliography.import/sync`, `export`, `sparql`, `dedup-review`. Reasoning/extraction results
are **candidates** — the SDK surfaces them as advisory until an explicit `resolve` call, never
materializing them silently (PALS's Law at the reasoning boundary).

---

## 6. Quality-attribute scenarios (SEI template)

### 6.1 Contract-drift detection
- **Source:** backend maintainer merges a schema change to `frame_core`.
- **Stimulus:** the served `/openapi.json` no longer matches the pinned `frame-contract` snapshot.
- **Environment:** CI, on every SDK build and on a scheduled nightly against a live staging server.
- **Artifact:** `frame-contract/openapi.json`.
- **Response:** CI **fails** (or nightly alerts) with a structural diff of added/removed/changed paths and schemas.
- **Response measure:** 100% of path/schema additions, removals, and required-field changes detected; zero merges of an SDK release against a stale snapshot.

### 6.2 Method-logic port-divergence detection (the dominant risk)
- **Source:** any change to a canonical derivation/invariant in `@frame/core`.
- **Stimulus:** a Python (or any non-reference) derivation path produces output differing from `@frame/core`.
- **Environment:** CI, every Python SDK build.
- **Artifact:** the Python `derive`/`invariants` layer.
- **Response:** the golden-vector conformance suite **fails the build**.
- **Response measure:** every vector in `frame-contract/vectors/` (seeded from the H(668) fixture + property-generated edge cases) matches byte-for-byte after JSON canonicalization; coverage ≥ one vector per public function and per documented branch.

### 6.3 Remediation determinism
- **Source:** an agent issues a write that the server rejects with an `ER:*` envelope.
- **Stimulus:** the SDK's auto-remediation is enabled.
- **Environment:** integration tests against a real backend returning 422/404/409/412/429.
- **Artifact:** the remediation engine.
- **Response:** it branches solely on `code` + `remediation.action`, performs the prescribed step, retries iff `retryable`, bounded by `maxAttempts`.
- **Response measure:** zero control-flow decisions read from `detail`/`title` (asserted by test doubles whose `detail` is randomized); identical action sequence across both language SDKs for the same envelope (cross-language golden trace).

---

## 7. Drift-Guard Register (the spine)

Every place two representations of one truth can diverge is a **seam**. Each seam gets a
named guard, a mechanism, a CI gate, and an explicit failure mode. A seam without a gate is
a latent contradiction.

| ID | Seam (what can diverge) | Guard | Mechanism | CI/Runtime gate | Failure mode if unguarded |
|---|---|---|---|---|---|
| **S1** | Server contract ↔ SDK CRUD types | **Pinned snapshot + freshness diff** | `frame-contract/openapi.json` is committed; a job fetches live `/openapi.json` and structurally diffs | CI fail on diff (build) + nightly alert (staging) | SDK silently omits/ misshapes new endpoints |
| **S2** | Canonical derivation single-source ↔ its copies (`frame-core.ts`, `static/refs/schemas/frame-derive.ts` — **still a live duplicate, F2**, and the reference Zod in `static/refs/schemas/frame-schema.ts`, which `src/` imports **nowhere**, F7) | **Extract `@frame/core`; ban duplicate impls; demote or generate the `static/refs/*` mirrors** | Server + TS SDK import the one module; a lint/grep gate forbids a second definition of `deriveFrontier`/`frameConfidenceFromClauses`/`monitorWatches`; `static/refs/schemas/frame-derive.ts` and `static/refs/schemas/frame-schema.ts` are reduced to a generated, byte-checked mirror or banner-marked non-authoritative | CI fail if a duplicate symbol definition appears outside `@frame/core` | Two derivations disagree; the "convergence target" silently describes a contract the server no longer implements |
| **S3** | TS derivation ↔ Python derivation | **Delegation (no port) by default; vectors if ported** | Python `derive` calls `@frame/core` (SDK-ADR-2): server endpoint or embedded JS/subprocess. If a pure-Python port is opted in, it is gated by S4 | CI conformance run (§6.2) | Python computes a frontier/confidence the server would not |
| **S4** | Golden vectors ↔ reference impl | **Generated, never authored** | `frame-contract/vectors/` is regenerated deterministically from `@frame/core` in CI; a staleness check regenerates and diffs | CI fail if regenerated vectors differ from committed | Tests pin stale behavior and pass while wrong |
| **S5** | `ER:*` taxonomy ↔ SDK error classes | **Generated map + exhaustiveness test** | Error-class table generated from the server registry / OpenAPI error components; a test asserts every `ER:*` code has a class and a remediation handler | CI fail on unhandled/extra code | An agent meets an `ER:*` the SDK can't classify → falls back to prose parsing |
| **S6** | Model ↔ instance (does the whole thing round-trip?) | **H(668) round-trip equality** | Load `static/fixture/frame-hadamard-consolidated.json` via the SDK, export, assert structural equality (the framework's own completeness bar) | CI integration test | Lossy SDK serialization undetected |
| **S7** | Contract semver ↔ SDK compatibility range — **runtime** | **Version preflight assertion** | SDK ships `minContract`/`maxContract`; at init it reads `/openapi.json` `info.version` (or `/healthz` build) and asserts compatibility | Runtime: throw/warn on mismatch (SDK-ADR-5) | Silent corruption against an incompatible deployment |
| **S8** | Docs/examples ↔ real API | **Runnable doctests** | README/code examples executed against a live backend in CI | CI fail on broken example | Docs lie (the failure mode FRAME's own doc-hygiene warns of) |
| **S9** | Controlled-vocabulary **code families** (operators `SBO`/`GBO`, `LDR`/`GEN`, BCP `CL:*`/`NQ:*`/`MBC-*`/assignment-status) ↔ their 3–4 hand-mirrors (vocab doc, `frame-core.ts`, `frame-schema.ts`, `entities.ts`) — **unguarded today** (drift-risk-map #1) | **Single source `@frame/core`; exhaustiveness vector** | These are jsonb + app-validated, so OpenAPI carries no enum for them (F8). The SDK sources each family from `@frame/core` and a golden vector asserts the served `/frame/vocabulary` set ≡ the doc ≡ the SDK enum | CI fail if any family member is in one mirror but not another | The SDK accepts/emits an operator or `CL:`/`NQ:`/`MBC` code the server (or the doc) does not recognize |

**Owner assignment.** S2, S3, S4, **S9** (the method-logic / vocabulary seams that have no
natural language-team owner) are owned by the `frame-contract` CI pipeline — the concern §2
flagged as ownerless. S1/S7 are owned by release engineering. S5/S6/S8 by each SDK's CI.

> **Server-side CI gap — CLOSED.** Two server guards that the SDK's contract freshness leans
> on — `check:db-generate` (schema ↔ migration idempotency) and the real-Postgres tenant
> isolation proof — were once absent from `ci.yml`. Both now run there: `check:db-generate`
> as its own step, and the isolation proof inside `npm run test:postgres`, which executes
> **every** `test/integration/*.postgres.test.ts` against the workflow's Postgres service.
> The narrower predecessor (`test:postgres-rls`, one file) is why 55 assertions reported as
> *skipped* rather than run; `test/architecture/postgres-proofs-run-in-ci.test.ts` now fails
> if that step stops selecting any proof file. S1's "snapshot is faithful to the server"
> assumption no longer rests on guards that can be green-on-stale.

---

## 8. Architecture Decision Records

> **Scope note.** These decisions are **SDK-internal** and numbered `SDK-ADR-N` to avoid
> collision with the repository's accepted ADR registry under `docs/adr/`
> ([0001 error envelope](../adr/0001-agent-actionable-error-envelope.md),
> [0002 operator-owned](../adr/0002-operator-owned-codebase.md)) — per the convention that
> registry promotion takes the next free `docs/adr/` number. They were `ADR-000N` in the
> 2026-06-05 draft; the renumbering is cosmetic (no decision changed).

### SDK-ADR-1: Data shapes are codegen'd from the OpenAPI 3.1 snapshot, not from Zod reuse
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** Two language targets (TS + Python). The Zod contract is TypeScript-only; Python cannot import it. A single neutral source for *data shapes* is required. The server serves OpenAPI 3.1, but the document is assembled at **boot** by runtime injection over a static base (F4) — so the snapshot must be captured from a *running* server, and it carries **no enum component for the jsonb code families** (F8). Quality attributes in tension: portability vs. fidelity/ergonomics.
- **Options considered:**
  - **A — OpenAPI codegen for both languages.** Pros: one neutral source; Python first-class; bumps are one regen. Cons: generated TS types are less precise than the source Zod (e.g. `superRefine` cross-field rules vanish).
  - **B — Zod reuse for TS, OpenAPI codegen for Python.** Pros: best TS fidelity. Cons: two sources for "the same" types → a TS/Python shape seam with no cheap guard.
  - **C — Hand-write both.** Rejected outright: 45×5×2 surfaces maintained by hand is folklore generation.
- **Decision:** **A**, with two refinements — (i) TS *augments* the generated CRUD types by re-exporting the cross-field **invariants** from `@frame/core` (SDK-ADR-2), so the rules Zod's `superRefine` encodes are enforced via §5.4 preflight rather than lost; (ii) the **code-family value sets** that OpenAPI flattens to strings (F8) are likewise sourced from `@frame/core` and guarded by S9. Data *shapes*: one source (the running server's OpenAPI). Data *laws and code families*: one source (`@frame/core`).
- **Consequences:** +Python is first-class with no shape seam. +Contract bump = regenerate `frame-contract` once. −Generated TS types are nominally weaker than raw Zod; mitigated by preflight. Commits us to keeping `/openapi.json` complete (see §10 risk R1).
- **Compliance/verification:** S1 (freshness diff). Signal it was wrong: recurring need to hand-edit generated types ⇒ the OpenAPI doc is under-specified; fix the generator, not the SDK.

### SDK-ADR-2: Canonical derivations/invariants have one implementation (`@frame/core`); Python delegates, never ports
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** `deriveFrontier`, `frameConfidenceFromClauses`, `monitorWatches`, and the `assert*` invariants are TypeScript with no OpenAPI representation. "Derived, not asserted — one implementation, every consumer calls it" is FRAME's stated root principle. A naïve Python port creates a second implementation — precisely the drift FRAME forbids. The project's own Python migrator already refuses to re-implement and delegates to the server (F3).
- **Options considered:**
  - **A — Hand-port to Python, gate with golden vectors.** Pros: offline, idiomatic Python. Cons: a *second implementation* exists; vectors *detect* drift but every derivation change is now a two-language change. Contradicts the precedent in F3.
  - **B — Python delegates to `@frame/core`** via (i) the server's derived endpoints (`/frontier`, `/generativeness`, `/brief`) for online use, or (ii) an embedded JS runtime / `subprocess` over a published `@frame/core` JS bundle for local use. Pros: **one implementation — drift eliminated by construction**, matches F3. Cons: Python's local path needs a JS runtime or network; not pure-Python.
  - **C — No derivation in any SDK; always call the server.** Pros: zero local logic. Cons: loses the *frontier drift report* (§5.5) — you cannot cross-check the server against itself; loses all offline capability.
- **Decision:** **B as default.** Python's `derive`/`invariants` delegate to `@frame/core` (server endpoints online; embedded JS/subprocess offline), mirroring the migrator's established pattern. **A is an opt-in pure-Python path** for JS-runtime-free environments, and *only* under the S4 golden-vector gate; when opted in, the divergence risk is the operator's explicit, gated choice. **C** is the documented fallback if neither runtime nor port is acceptable, accepting the loss of offline cross-check.
- **Consequences:** +The dominant drift risk (S3) is *eliminated*, not merely *detected*, on the default path. +Consistency with existing tooling (F3). −Python offline requires shipping a JS bundle or runtime dependency; documented and version-pinned. −The frontier-drift feature requires the local path (B-ii or A), so a C-only deployment loses it.
- **Compliance/verification:** S3 + S4. Signal it was wrong: if the JS-runtime dependency proves intolerable in real Python deployments *and* offline cross-check is unused, collapse to **C**.

### SDK-ADR-3: The remediation engine is a first-class layer, opt-in and bounded
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** F5 — the `ER:*` envelope is designed for deterministic machine recovery. Hidden/unbounded retries, however, mask real failures and break idempotency assumptions for stochastic (LLM) callers.
- **Options considered:**
  - **A — Always auto-remediate.** Pros: simplest call site. Cons: silent retries hide bugs; surprising side effects (auto-`create_referent` mutates the graph).
  - **B — Opt-in, bounded, explicit per-action toggles.** Pros: caller controls blast radius; auditable. Cons: more API surface.
  - **C — Expose typed errors only; remediation is the caller's job.** Pros: zero magic. Cons: throws away F5, the SDK's main value.
- **Decision:** **B.** Default off; enabled per-call with explicit toggles (`createReferent`, `reread`, `rateLimit`) and a `maxAttempts` bound. Every remediation step is logged.
- **Consequences:** +Deterministic, auditable recovery. +Same behavior both languages (cross-language golden trace, §6.3). −Callers must opt in to get the headline benefit; documented prominently.
- **Compliance/verification:** §6.3 scenario; S5 exhaustiveness.

### SDK-ADR-4: Topology — extract `@frame/core`; ship `frame-contract` + two SDK packages
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** Operator chose separately published packages. The server today is a single private `problem_studio` package with no `exports` map (F6) and *two* copies of the derivation logic (F2).
- **Options considered:**
  - **A — Vendor a copy of the derivation into each SDK.** Rejected: institutionalizes S2/S3 drift.
  - **B — Extract `@frame/core` (the `frame-core.ts` enums/derivations/invariants/code-families + the runtime request schemas) as a published package; server and TS SDK depend on it; `frame-contract` (OpenAPI snapshot + vectors + fixtures) is generated from it; Python SDK delegates to it.** *(Correction per F7: the runtime contract is `src/generated/db/schema.ts` + `src/application/crud/entities.ts` + `src/domain/frame-core.ts` — the canonical, operator-owned source per repo ADR-0002 — **not** `static/refs/schemas/frame-schema.ts`, which is an unimported reference copy and a drift seam in its own right, S2/F7.)*
  - **C — Keep everything in the server repo; SDKs live as monorepo packages.** Pros: lockstep. Cons: operator chose separate repos; also doesn't by itself fix F2.
- **Decision:** **B.** First close the *existing* S2 drift inside the server repo: make `src/domain/frame-core.ts` + `src/application/crud/entities.ts` the sole runtime definitions, reduce `static/refs/schemas/frame-derive.ts` **and** `static/refs/schemas/frame-schema.ts` to generated/byte-checked mirrors (or banner them non-authoritative and delete the duplication), then extract `@frame/core`. `frame-contract` is a pure build artifact of `@frame/core` + a *running*-server snapshot.
- **Consequences:** +One source feeds server, both SDKs, and the contract artifacts. +Fixing F2 removes a *present* defect. −Three release trains to coordinate (versioning policy in SDK-ADR-5). −Requires adding an `exports` map and a publish pipeline to the server repo.
- **Compliance/verification:** S2 grep/lint gate; S1/S4 generation gates.

### SDK-ADR-5: Runtime contract-compatibility guard + semver policy
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** Three independently versioned trains can be deployed in incompatible combinations. CI guards catch build-time drift; nothing catches a *deployment-time* mismatch (an SDK pointed at an older/newer server).
- **Options considered:**
  - **A — Trust semver, no runtime check.** Cons: silent corruption against an incompatible server.
  - **B — Runtime preflight:** at client init, read `/openapi.json` `info.version` (or `/healthz` build id) and assert it falls in the SDK's `[minContract, maxContract]`; throw (strict) or warn (lenient) on mismatch.
- **Decision:** **B**, strict-by-default with a documented lenient escape hatch. Semver policy: `frame-contract` MAJOR on any breaking schema/derivation change; SDKs declare the contract range they support; a contract MAJOR forces a coordinated SDK MAJOR.
- **Consequences:** +Drift becomes a loud, early failure (S7). −One extra request at init (cacheable); −requires the server to expose a stable version field (it does, via OpenAPI `info.version`).
- **Compliance/verification:** S7.

---

## 9. Trade-off matrix — method-logic source of truth (SDK-ADR-2 crux)

| Quality attribute | A: Hand-port + vectors | B: Delegate to `@frame/core` *(chosen)* | C: Server-only |
|---|---|---|---|
| **Drift safety** | Detected, not prevented | **Prevented by construction** | Prevented (one impl) |
| **Offline capability** | Yes (pure Python) | Yes (embedded JS) / No (server mode) | **No** |
| **Frontier cross-check feature** | Yes | Yes (local mode) | **No** (can't check server vs itself) |
| **Python purity** | **Pure** | JS runtime dep | Pure |
| **Maintenance cost / change** | High (2 impls, every change) | **Low (1 impl)** | **Lowest** |
| **Consistency w/ existing tooling (F3)** | Contradicts | **Matches** | Matches |
| **TCO (build+operate+change)** | Highest | **Moderate** | Lowest, but feature-poor |

C minimizes cost but deletes a headline feature and offline use; A maximizes Python purity
but reintroduces the exact drift FRAME exists to remove. **B** is the defensible middle that
honors the project's own precedent.

---

## 10. Risks & uncertainties (marked)

- **R1 (well-grounded):** SDK-ADR-1 assumes a captured `/openapi.json` fully documents the ~12 *non-CRUD* routes and the complete `ER:*` error schema. Because the document is **assembled at boot** (F4), the snapshot must be taken from a *running* server — the static `src/generated/openapi.ts` file is incomplete by design and must not be the codegen input. The non-CRUD routes are hand-registered; if any omit OpenAPI metadata, codegen silently drops them. **Mitigation:** Milestone M0 boots the server, captures `/openapi.json`, and verifies completeness against the route modules *before* any codegen. Blocking prerequisite.
- **R2 (well-grounded):** F2 — the existing `frame-core.ts` vs `frame-derive.ts` duplication — means S2 is a *present* defect, not a hypothetical. The SDK work should not start until SDK-ADR-4's "close S2 first" step is done, else the SDK inherits an already-forked source.
- **R3 (interpretive, my judgment):** SDK-ADR-2's embedded-JS path for Python adds operational weight to the Python wheel. I judge this acceptable because the project already shells to TS from Python tooling (F3), but I have not benchmarked startup/throughput of an embedded-JS call vs a server round-trip; the operator should measure at M4 before committing the offline path.
- **R4 (interpretive):** The "full method layer" is the largest, least-codegen-able surface and the one most likely to lag the server's evolving method docs. Its only real guard is S6 (H(668) round-trip) + human review; there is no cheap automatic gate for "the Session runner still matches frame-method §3." Treat method-layer changes as requiring doc-linked review.
- **R5 (well-grounded):** Three release trains raise coordination cost. SDK-ADR-5's semver policy bounds it but does not remove it; a contract MAJOR is a fan-out event across both SDKs.
- **R6 (well-grounded):** F8 — the jsonb code families (operators, `CL:*`, `NQ:*`, `MBC-*`, assignment statuses) are absent from OpenAPI as enums, are unguarded across their 3–4 mirrors server-side today (drift-risk-map #1), and the BCP family was *just added*, widening the surface. An OpenAPI-only SDK would type them as free strings and accept illegal codes. **Mitigation:** S9 — source from `@frame/core`, add the exhaustiveness vector; do not start CRUD codegen for entities carrying these fields (`Trial`, `StructuralScan`, `BreakthroughClassification`, `ProposedTrial`) without it.

---

## 11. Milestones (sized; no time estimates, per project rule)

| ID | Size | Deliverable | Exit gate |
|---|---|---|---|
| **M0** | XS | Capture `/openapi.json` from a running server + verify completeness vs route modules (R1); resolve F2/F7 by making `frame-core.ts` + `entities.ts` the sole runtime source and demoting `static/refs/schemas/frame-derive.ts`/`frame-schema.ts`; inventory the F8 code families; wire `check:db-generate` + `test:postgres-rls` into `ci.yml` | Snapshot documents 100% of CRUD + non-CRUD + `ER:*`; no duplicate derivation symbol (S2); every F8 family enumerated for S9; server-side freshness guards run in CI |
| **M1** | S | `@frame/core` extracted & published; `frame-contract` (OpenAPI snapshot + generated golden vectors + H(668) fixture) | S1/S4 generation gates green |
| **M2** | M | TS SDK core: transport, typed `ER:*` errors, CRUD codegen, remediation engine; derive/invariants re-export `@frame/core` | §6.3 + S5 pass |
| **M3** | M | TS method layer: Session runner, VL preflight, frontier drift, monitor, resumption guard | S6 H(668) round-trip passes |
| **M4** | L | Python SDK: CRUD codegen; ported transport/errors/remediation; **derive/invariants delegated to `@frame/core` (SDK-ADR-2)**; method layer; benchmark embedded-JS vs server mode (R3) | §6.2 conformance + cross-language remediation trace pass |
| **M5** | S | Packaging & release: dual TS build (ESM/CJS), Python wheel, both READMEs with `@DISCLAIMER.md` + frontmatter, runtime version guard (S7), CI wiring all of §7 | All §7 gates wired; S8 doctests pass |

---

## 12. Compliance summary — how we know the architecture is honored

The architecture is being honored iff **every row of §7 has a live, failing-when-violated
gate**. The single most important one is **S2/S3/S4**: there is exactly one implementation
of each canonical derivation, every consumer calls it, and any attempt to add a second is
caught — in CI for build-time copies, by construction (delegation) for the Python path, and
by golden vectors for any opted-in port. If that holds, the SDK cannot tell a different
story than the server it mirrors, in either language. That property — not the diagrams — is
the deliverable.

---

## References — verify independently

- IETF, *RFC 9457: Problem Details for HTTP APIs*, 2023.
- ISO/IEC/IEEE 42010, *Systems and software engineering — Architecture description*, 2011 (rev. 2022).
- M. Nygard, *Documenting Architecture Decisions*, 2011 (ADR format).
- SEI, *quality-attribute scenario* and *ATAM* — Bass, Clements, Kazman, *Software Architecture in Practice*, 4th ed., Addison-Wesley, 2021.
- M. Conway, "How Do Committees Invent?", *Datamation*, 1968 (Conway's Law).
- Project-internal (this repo, verify against the cited paths): [frame-method.md](../../static/refs/human-readable/frame-method.md), [frame-vocabulary.md](../../static/refs/human-readable/frame-vocabulary.md) (incl. §6.3 BCP-VOCAB), [frame-schema.ts](../../static/refs/schemas/frame-schema.ts) *(reference copy — unimported, F7)*, [src/domain/frame-core.ts](../../src/domain/frame-core.ts), [src/application/crud/entities.ts](../../src/application/crud/entities.ts), [src/application/crud/register.ts](../../src/application/crud/register.ts), [scripts/load_unified_fixture.py](../../scripts/load_unified_fixture.py).
- Repo decision registry (distinct from this doc's SDK-ADRs): [docs/adr/0001 — error envelope](../adr/0001-agent-actionable-error-envelope.md), [docs/adr/0002 — operator-owned codebase](../adr/0002-operator-owned-codebase.md).
- Companion drift analysis (this refresh draws on it): `drift-risk-map.md` / `drift-risk-map.svg` (generated artifacts, not committed).
