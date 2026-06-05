---
title: "FRAME SDK — Architecture Specification & Drift-Guard Register"
author: Claude (Anthropic), under the system-architect skill
date: "2026-06-05"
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

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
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
| F1 | The canonical derivations the server **runs** live in `src/domain/frame-core.ts` (`deriveFrontier`, `frameConfidenceFromClauses`, `monitorWatches`). | [src/domain/frame-core.ts:289,484,569](../src/domain/frame-core.ts); imported by [src/application/frontier.ts:12](../src/application/frontier.ts#L12) | The SDK's reference derivation source is `frame-core.ts`, **not** the ref doc. |
| F2 | `static/refs/frame-derive.ts` is a **second copy** of the same derivation logic. | [static/refs/frame-derive.ts](../static/refs/frame-derive.ts) vs F1 | A drift seam **exists today** (S2). The SDK must not add a third copy. |
| F3 | The Python migrator **refuses to re-implement** derivation/validation; it replays through CRUD and lets the server's domain laws derive, citing PALS's Law. | [scripts/load_unified_fixture.py:1-40](../scripts/load_unified_fixture.py) | The project has already chosen *delegate, never port* for Python. ADR-0002 follows that precedent. |
| F4 | The contract is generated and served as OpenAPI 3.1 at `GET /openapi.json` from the same Zod + Drizzle definitions storage uses. | backend (`src/generated/openapi.ts`), per [frame-method.md §6](../static/refs/frame-method.md) | A language-neutral source-of-truth for data shapes already exists — usable by both TS and Python codegen. |
| F5 | The error envelope is a **machine contract** (RFC 9457 + FRAME extensions): branch on `code`, act on `remediation.action`, retry iff `retryable`. | [frame-vocabulary.md §12](../static/refs/frame-vocabulary.md); `src/generated/errors.ts` | A typed **remediation engine** is the SDK's highest-value layer (§5.2). |
| F6 | Server package is `problem_studio@1.0.0`, ESM, no `exports` map. | [package.json](../package.json) | To publish a shared core, an `exports` entry and an extracted package are prerequisites (ADR-0004). |

> RFC 9457 = *Problem Details for HTTP APIs* (IETF, 2023). ISO/IEC/IEEE 42010 = *Systems and software engineering — Architecture description* (2011/2022). Both should be verified by the reader.

---

## 1. Problem restatement

Build two client libraries that let a caller — frequently an **LLM agent** — drive FRAME
correctly: create and read the ~45 flat CRUD resources, call the ~12 non-CRUD endpoints,
recover deterministically from the `ER:*` error envelope, and run FRAME's *method* (the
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
| **Backend maintainer** | The SDK must not become a second source of truth that contradicts the server | Single-core extraction (ADR-0004), drift register (§7) |
| **Release/operator** | Versioned compatibility; loud failure on contract mismatch, not silent corruption | Runtime version guard (ADR-0005), CI freshness gates (§7) |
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
functions. Resolving that without recreating drift is the whole architecture (ADR-0002).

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
    PD["derive+invariants = DELEGATED to @frame/core (ADR-0002)"]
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
| `ER:VAL` / `ER:FBD` / `ER:NIMP` | (none) | throw typed; `retryable:false` — no auto-retry |

`detail`/`title` are never parsed for control flow. Determinism of this engine is itself a
quality-attribute scenario (§6.3) and a drift seam (S5).

### 5.3 Resources (CRUD) — codegen
~45 entities × 5 ops, generated from the `frame-contract` OpenAPI snapshot. Each create/
update validates input *before the wire* against the contract schema (TS: Zod from
`@frame/core`; Python: generated pydantic models).

### 5.4 Verification-Law preflight
The SDK is the boundary an untrusted producer (human or LLM) crosses (PALS's Law). Before a
write it runs the canonical invariants from `@frame/core` — `assertClaimEvidenceConsistency`,
`assertClaimDagAcyclic`, `isLegalClaimState`, `assertStableAtSessionBoundary` — so a `VRF`
claim with no `{E:PRF,E:CMP,E:ENM,E:REF}` evidence is rejected locally with the same law the
server would cite, not after a round-trip. Preflight is *advisory and identical to* the
server check (same code), never a *substitute* for it.

### 5.5 Method layer (the "full method" deliverable)
| Component | Encodes | Source |
|---|---|---|
| **Session runner** | §3 attempt protocol: Formalize→Scan→Attempt→Verdict; emits `GateRecord`s at GT-1..5; enforces "`TO:FAL` ⇒ ≥1 insight + failureMode" | frame-method §3, frame-schema `TrialCreate` |
| **Frontier drift report** | server-derived `/problems/{id}/frontier` vs locally-derived `deriveFrontier` — *the divergence is the finding* | `@frame/core` (F1) |
| **Confidence/verdict view** | `frameConfidenceFromClauses` over verdict-critical clauses | `@frame/core` |
| **Living-monitor eval** | `monitorWatches`; weak evidence (`E:HEU`/`E:NIL`) fires nothing | `@frame/core` |
| **Resumption guard** | a resuming caller must read the `Resumption` brief and refuse strategies isomorphic to an `FR:DED` one | frame-method §3.4 |
| **Structural-scan helper** | persist the BCP operator scan (`sTuple`, assessments, ranked candidates) | frame-schema `StructuralScanCreate` |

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
| **S2** | Canonical derivation single-source ↔ its copies (`frame-core.ts`, `static/refs/frame-derive.ts`, any SDK copy) — **exists today (F2)** | **Extract `@frame/core`; ban duplicate impls** | Server + TS SDK import the one module; a lint/grep gate forbids a second definition of `deriveFrontier`/`frameConfidenceFromClauses`/`monitorWatches`; `static/refs/*` reduced to a generated, byte-checked mirror or deleted | CI fail if a duplicate symbol definition appears outside `@frame/core` | Two derivations disagree; "derived, not asserted" is violated at the root |
| **S3** | TS derivation ↔ Python derivation | **Delegation (no port) by default; vectors if ported** | Python `derive` calls `@frame/core` (ADR-0002): server endpoint or embedded JS/subprocess. If a pure-Python port is opted in, it is gated by S4 | CI conformance run (§6.2) | Python computes a frontier/confidence the server would not |
| **S4** | Golden vectors ↔ reference impl | **Generated, never authored** | `frame-contract/vectors/` is regenerated deterministically from `@frame/core` in CI; a staleness check regenerates and diffs | CI fail if regenerated vectors differ from committed | Tests pin stale behavior and pass while wrong |
| **S5** | `ER:*` taxonomy ↔ SDK error classes | **Generated map + exhaustiveness test** | Error-class table generated from the server registry / OpenAPI error components; a test asserts every `ER:*` code has a class and a remediation handler | CI fail on unhandled/extra code | An agent meets an `ER:*` the SDK can't classify → falls back to prose parsing |
| **S6** | Model ↔ instance (does the whole thing round-trip?) | **H(668) round-trip equality** | Load `static/fixture/frame-hadamard-consolidated.json` via the SDK, export, assert structural equality (the framework's own completeness bar) | CI integration test | Lossy SDK serialization undetected |
| **S7** | Contract semver ↔ SDK compatibility range — **runtime** | **Version preflight assertion** | SDK ships `minContract`/`maxContract`; at init it reads `/openapi.json` `info.version` (or `/healthz` build) and asserts compatibility | Runtime: throw/warn on mismatch (ADR-0005) | Silent corruption against an incompatible deployment |
| **S8** | Docs/examples ↔ real API | **Runnable doctests** | README/code examples executed against a live backend in CI | CI fail on broken example | Docs lie (the failure mode FRAME's own doc-hygiene warns of) |

**Owner assignment.** S2, S3, S4 (the multi-language method-logic seams) are owned by the
`frame-contract` CI pipeline, *not* by either language team — this is the concern §2 flagged
as ownerless. S1/S7 are owned by release engineering. S5/S6/S8 by each SDK's CI.

---

## 8. Architecture Decision Records

### ADR-0001: Data shapes are codegen'd from the OpenAPI 3.1 snapshot, not from Zod reuse
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** Two language targets (TS + Python). The Zod contract is TypeScript-only; Python cannot import it. A single neutral source for *data shapes* is required. The server already emits OpenAPI 3.1 (F4). Quality attributes in tension: portability vs. fidelity/ergonomics.
- **Options considered:**
  - **A — OpenAPI codegen for both languages.** Pros: one neutral source; Python first-class; bumps are one regen. Cons: generated TS types are less precise than the source Zod (e.g. `superRefine` cross-field rules vanish).
  - **B — Zod reuse for TS, OpenAPI codegen for Python.** Pros: best TS fidelity. Cons: two sources for "the same" types → a TS/Python shape seam with no cheap guard.
  - **C — Hand-write both.** Rejected outright: 45×5×2 surfaces maintained by hand is folklore generation.
- **Decision:** **A**, with one refinement — TS *augments* the generated CRUD types by re-exporting the cross-field **invariants** from `@frame/core` (ADR-0002), so the rules Zod's `superRefine` encodes are enforced via §5.4 preflight rather than lost. Data *shapes*: one source (OpenAPI). Data *laws*: one source (`@frame/core`).
- **Consequences:** +Python is first-class with no shape seam. +Contract bump = regenerate `frame-contract` once. −Generated TS types are nominally weaker than raw Zod; mitigated by preflight. Commits us to keeping `/openapi.json` complete (see §10 risk R1).
- **Compliance/verification:** S1 (freshness diff). Signal it was wrong: recurring need to hand-edit generated types ⇒ the OpenAPI doc is under-specified; fix the generator, not the SDK.

### ADR-0002: Canonical derivations/invariants have one implementation (`@frame/core`); Python delegates, never ports
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** `deriveFrontier`, `frameConfidenceFromClauses`, `monitorWatches`, and the `assert*` invariants are TypeScript with no OpenAPI representation. "Derived, not asserted — one implementation, every consumer calls it" is FRAME's stated root principle. A naïve Python port creates a second implementation — precisely the drift FRAME forbids. The project's own Python migrator already refuses to re-implement and delegates to the server (F3).
- **Options considered:**
  - **A — Hand-port to Python, gate with golden vectors.** Pros: offline, idiomatic Python. Cons: a *second implementation* exists; vectors *detect* drift but every derivation change is now a two-language change. Contradicts the precedent in F3.
  - **B — Python delegates to `@frame/core`** via (i) the server's derived endpoints (`/frontier`, `/generativeness`, `/brief`) for online use, or (ii) an embedded JS runtime / `subprocess` over a published `@frame/core` JS bundle for local use. Pros: **one implementation — drift eliminated by construction**, matches F3. Cons: Python's local path needs a JS runtime or network; not pure-Python.
  - **C — No derivation in any SDK; always call the server.** Pros: zero local logic. Cons: loses the *frontier drift report* (§5.5) — you cannot cross-check the server against itself; loses all offline capability.
- **Decision:** **B as default.** Python's `derive`/`invariants` delegate to `@frame/core` (server endpoints online; embedded JS/subprocess offline), mirroring the migrator's established pattern. **A is an opt-in pure-Python path** for JS-runtime-free environments, and *only* under the S4 golden-vector gate; when opted in, the divergence risk is the operator's explicit, gated choice. **C** is the documented fallback if neither runtime nor port is acceptable, accepting the loss of offline cross-check.
- **Consequences:** +The dominant drift risk (S3) is *eliminated*, not merely *detected*, on the default path. +Consistency with existing tooling (F3). −Python offline requires shipping a JS bundle or runtime dependency; documented and version-pinned. −The frontier-drift feature requires the local path (B-ii or A), so a C-only deployment loses it.
- **Compliance/verification:** S3 + S4. Signal it was wrong: if the JS-runtime dependency proves intolerable in real Python deployments *and* offline cross-check is unused, collapse to **C**.

### ADR-0003: The remediation engine is a first-class layer, opt-in and bounded
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** F5 — the `ER:*` envelope is designed for deterministic machine recovery. Hidden/unbounded retries, however, mask real failures and break idempotency assumptions for stochastic (LLM) callers.
- **Options considered:**
  - **A — Always auto-remediate.** Pros: simplest call site. Cons: silent retries hide bugs; surprising side effects (auto-`create_referent` mutates the graph).
  - **B — Opt-in, bounded, explicit per-action toggles.** Pros: caller controls blast radius; auditable. Cons: more API surface.
  - **C — Expose typed errors only; remediation is the caller's job.** Pros: zero magic. Cons: throws away F5, the SDK's main value.
- **Decision:** **B.** Default off; enabled per-call with explicit toggles (`createReferent`, `reread`, `rateLimit`) and a `maxAttempts` bound. Every remediation step is logged.
- **Consequences:** +Deterministic, auditable recovery. +Same behavior both languages (cross-language golden trace, §6.3). −Callers must opt in to get the headline benefit; documented prominently.
- **Compliance/verification:** §6.3 scenario; S5 exhaustiveness.

### ADR-0004: Topology — extract `@frame/core`; ship `frame-contract` + two SDK packages
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** Operator chose separately published packages. The server today is a single private `problem_studio` package with no `exports` map (F6) and *two* copies of the derivation logic (F2).
- **Options considered:**
  - **A — Vendor a copy of the derivation into each SDK.** Rejected: institutionalizes S2/S3 drift.
  - **B — Extract `@frame/core` (enums, `frame-schema` Zod, derivations, invariants) as a published package; server and TS SDK depend on it; `frame-contract` (OpenAPI snapshot + vectors + fixtures) is generated from it; Python SDK delegates to it.**
  - **C — Keep everything in the server repo; SDKs live as monorepo packages.** Pros: lockstep. Cons: operator chose separate repos; also doesn't by itself fix F2.
- **Decision:** **B.** First close the *existing* S2 drift inside the server repo: make `src/domain/frame-core.ts` the sole definition, reduce `static/refs/frame-derive.ts` to a generated/byte-checked mirror or delete it, then extract `@frame/core`. `frame-contract` is a pure build artifact of `@frame/core` + a server snapshot.
- **Consequences:** +One source feeds server, both SDKs, and the contract artifacts. +Fixing F2 removes a *present* defect. −Three release trains to coordinate (versioning policy in ADR-0005). −Requires adding an `exports` map and a publish pipeline to the server repo.
- **Compliance/verification:** S2 grep/lint gate; S1/S4 generation gates.

### ADR-0005: Runtime contract-compatibility guard + semver policy
- **Status:** proposed · **Date:** 2026-06-05
- **Context:** Three independently versioned trains can be deployed in incompatible combinations. CI guards catch build-time drift; nothing catches a *deployment-time* mismatch (an SDK pointed at an older/newer server).
- **Options considered:**
  - **A — Trust semver, no runtime check.** Cons: silent corruption against an incompatible server.
  - **B — Runtime preflight:** at client init, read `/openapi.json` `info.version` (or `/healthz` build id) and assert it falls in the SDK's `[minContract, maxContract]`; throw (strict) or warn (lenient) on mismatch.
- **Decision:** **B**, strict-by-default with a documented lenient escape hatch. Semver policy: `frame-contract` MAJOR on any breaking schema/derivation change; SDKs declare the contract range they support; a contract MAJOR forces a coordinated SDK MAJOR.
- **Consequences:** +Drift becomes a loud, early failure (S7). −One extra request at init (cacheable); −requires the server to expose a stable version field (it does, via OpenAPI `info.version`).
- **Compliance/verification:** S7.

---

## 9. Trade-off matrix — method-logic source of truth (ADR-0002 crux)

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

- **R1 (well-grounded):** ADR-0001 assumes `/openapi.json` fully documents the ~12 *non-CRUD* routes and the complete `ER:*` error schema. The non-CRUD routes are hand-registered; if any omit OpenAPI metadata, codegen silently drops them. **Mitigation:** Milestone M0 verifies snapshot completeness against the route modules *before* any codegen. This is a blocking prerequisite.
- **R2 (well-grounded):** F2 — the existing `frame-core.ts` vs `frame-derive.ts` duplication — means S2 is a *present* defect, not a hypothetical. The SDK work should not start until ADR-0004's "close S2 first" step is done, else the SDK inherits an already-forked source.
- **R3 (interpretive, my judgment):** ADR-0002's embedded-JS path for Python adds operational weight to the Python wheel. I judge this acceptable because the project already shells to TS from Python tooling (F3), but I have not benchmarked startup/throughput of an embedded-JS call vs a server round-trip; the operator should measure at M4 before committing the offline path.
- **R4 (interpretive):** The "full method layer" is the largest, least-codegen-able surface and the one most likely to lag the server's evolving method docs. Its only real guard is S6 (H(668) round-trip) + human review; there is no cheap automatic gate for "the Session runner still matches frame-method §3." Treat method-layer changes as requiring doc-linked review.
- **R5 (well-grounded):** Three release trains raise coordination cost. ADR-0005's semver policy bounds it but does not remove it; a contract MAJOR is a fan-out event across both SDKs.

---

## 11. Milestones (sized; no time estimates, per project rule)

| ID | Size | Deliverable | Exit gate |
|---|---|---|---|
| **M0** | XS | Verify `/openapi.json` completeness vs route modules (R1); resolve F2 by making `frame-core.ts` the sole derivation source (R2) | Snapshot documents 100% of CRUD + non-CRUD + `ER:*`; no duplicate derivation symbol (S2) |
| **M1** | S | `@frame/core` extracted & published; `frame-contract` (OpenAPI snapshot + generated golden vectors + H(668) fixture) | S1/S4 generation gates green |
| **M2** | M | TS SDK core: transport, typed `ER:*` errors, CRUD codegen, remediation engine; derive/invariants re-export `@frame/core` | §6.3 + S5 pass |
| **M3** | M | TS method layer: Session runner, VL preflight, frontier drift, monitor, resumption guard | S6 H(668) round-trip passes |
| **M4** | L | Python SDK: CRUD codegen; ported transport/errors/remediation; **derive/invariants delegated to `@frame/core` (ADR-0002)**; method layer; benchmark embedded-JS vs server mode (R3) | §6.2 conformance + cross-language remediation trace pass |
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
- Project-internal (this repo, verify against the cited paths): [frame-method.md](../static/refs/frame-method.md), [frame-vocabulary.md](../static/refs/frame-vocabulary.md), [frame-schema.ts](../static/refs/frame-schema.ts), [src/domain/frame-core.ts](../src/domain/frame-core.ts), [scripts/load_unified_fixture.py](../scripts/load_unified_fixture.py).
