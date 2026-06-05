
---
title: "FRAME Method"
date: 2026-06-04
disclaimer: |
  Nothing in this document should be taken for granted. This is the FRAME
  Method reference (the role formerly played by KTREE-SPEC). All terms are
  defined in frame-vocabulary.md and are not redefined here.
status: accepted
references: [frame-vocabulary.md, frame-schema.ts]
---

# FRAME Method

How an agent (human or AI) attacks a problem inside FRAME, and what FRAME
records and verifies while it does.

## 0. The Verification Law (the spine)

No surface is trusted because it sounds right. Anything produced by a
non-deterministic producer is **unverified** until a deterministic check
confirms it; text generation alone never exceeds `E:HEU`. The law is enforced
at three boundaries:

| Boundary | Untrusted producer | Check |
|---|---|---|
| Persistence | canonical-triple extractor | hash / SHACL / threshold before commit (PALS) |
| Protocol | an evidence tag without its tool call | the gates of §4 |
| Generation | an agent's `[Verify]`/`[Conclusion]` node | substance + type-match check |

## 1. The cycle

The macro loop is the five hypothesis phases. The Frontier and Closure phases
each run the **attempt protocol** (§3) one or more times; an attempt is one
`Trial` (see `frame-schema.ts`).

```
Input ─▶ Synthesis ─▶ Frontier ─▶ Closure ─▶ Evaluate ─┐
  ▲                   (attempts)  (attempts)            │
  └──────────────── refine / spawn / archive ◀──────────┘
```

| Phase | Produces | Reads |
|---|---|---|
| **Input** | claims, facts, works, sources | dedup verdict, prior briefing |
| **Synthesis** | derived/interpretive claims, citations; a structural scan (§2) | postulates, citation graph |
| **Frontier** | trials against open problems; findings | frontier (§3.4), operator scan |
| **Closure** | trials re-solving known problems better; `extends`/`improves`/`unifies` citations | prior art |
| **Evaluate** | problem verdict (`V:*`) + generativeness score; refine/spawn/archive/compound | all of the above |

## 2. Structural scan (Synthesis & Frontier)

Before attempting, scan the problem system `P = (Σ, φ, A, Ru, C, I, M, d_max)`
against the breakthrough operators (`SBO-1..7`, `GBO-1/2`). For each, ask
*"would applying this help?"*, rank by affirmative-diagnostic count and frontier
alignment, and feed the top candidate into the attempt as its `strategyType`.
Decomposition uses the `LDR-*`/`GEN-*` rules; the two families never share a code.
The scan is persisted as a **StructuralScan** (the `sTuple` layers, the per-operator
assessments with their diagnostics and rank, and the `rankedCandidates`), so
"why was `SBO-6` ranked HIGH?" is queryable data, not lost reasoning.

## 3. Attempt protocol (one Trial)

Four loops, run inside a Frontier or Closure phase. Gates are mandatory; a
skipped gate makes the result invalid even if correct.

1. **Formalize** — file/confirm the `Problem` and clauses. Gate **GT-1** (literature) and **GT-4** (reference) before asserting prior results.
2. **Scan** — §2. No gate (pure reasoning).
3. **Attempt** — execute the chosen strategy; record each step with quality + evidence type. Gate **GT-2** before any `E:CMP`, **GT-4** before any `E:REF`, **GT-5** (persist) on completion.
4. **Verdict** — check verdict-critical clauses; derive confidence; emit a `nodeVerdict`, rolled up to a `problemVerdict`. Gate **GT-3** before `V:SOL` (every verdict-critical clause tool-verified).

### 3.1 Gates = the Verification Law at the protocol boundary
`GT-1` literature · `GT-2` computation · `GT-3` verification (for `V:SOL`) ·
`GT-4` reference · `GT-5` persistence. Evidence→tool map: `E:CMP`→CAS/SAT,
`E:REF`→literature, `E:PRF`→formal-verification (or CAS for fully symbolic),
`E:ENM`→CAS/SAT. Without the tool, the tag downgrades to `E:HEU`. Each gate
emits a **GateRecord** (gate, `ToolClass`, query, result, evidence produced) —
the law becomes an auditable trail, not just a policy.

### 3.2 Recording (TRAIL → FRAME)
Every attempt is a `Trial`: strategy + execution + outcome + (if `TO:FAL`) a
failure mode with **fault** + ≥1 insight + residue. A failed attempt that yields
no insight is invalid (failure is information).

### 3.3 Obstruction (the ADA procedure)
When the chosen strategy is `ST:OBS`, run the five-phase stress-test:
decompose the target into a token DAG → reify assert/falsify pipelines →
evaluate (`ROBUST`/`BROKEN`/`CONTINGENT`/`UNDETERMINED`) → conceptual-gap
analysis (what missing concept would change the verdict) → self-application.
Results write into first-class `obstructions` (each `Obstruction.blocks` the
constructions it kills, driving the derived frontier); softer scope notes write
into `limitations`.

### 3.4 Frontier & resumption
The frontier is **derived**, never authored: each surviving strategy gets a
`frontierStatus` traced to the trials that set it. `FR:DED` is permanent. On
handoff, emit a `Resumption` brief (dead / promising / untried / next action /
do-not-repeat). A resuming agent MUST read it and respect `FR:DED`.

## 4. Verdict & generativeness (Evaluate)

The problem verdict follows the `V:*` decision tree; confidence is **computed**
from the verdict-critical `Clause` set by `frameConfidenceFromClauses()`
(vocabulary §4.3), not assigned. One attack run is a **Session** (formalization
level, tools, resource limits, and the Loop-4 verdict + change-condition); its
forward plan is a ranked list of **ProposedTrial**s, each of which a later
`Trial` discharges via `proposalId`. Generativeness is FRAME-native and **provisional until
calibrated** — an uncalibrated score is itself a surface the law forbids, so it
ships labelled as such:

```
inputCoverage    = claimsWithHypothesis / totalClaims
synthesisPower   = interpretiveFromPostulates / totalInterpretations
frontierExpansion= frontierProblemsEnabled / totalFrontier
closureImprove   = knownReSolved / totalKnown
compoundRate     = childHypothesesSpawned / totalHypotheses
score (provisional) = mean(...)   # flat weights are a placeholder
```

## 5. Anti-patterns (never)

- Tag `E:CMP`/`E:REF` without the tool call → it is `E:HEU`.
- Issue `V:SOL` with any verdict-critical clause unchecked → use `V:RUV`.
- Retry a strategy isomorphic to a `FR:DED` one without new information.
- Record a failed trial with no insight.
- Blame the strategy for an execution error (or vice-versa) — the **fault** field must be correct.
- Treat a breakthrough operator as a proof (it names the move *type*; execution needs domain work).
- Present the generativeness number as authoritative before calibration.

## 6. API surface

FRAME exposes one **uniform flat CRUD surface** plus a small set of **non-CRUD
endpoints** for derived reads and multi-step operations. The authoritative,
always-current route list is the generated OpenAPI document at **`GET
/openapi.json`** (rendered at `/docs` and `/redoc`). This section states the
*pattern* and the genuine exceptions — not a hand-maintained enumeration, which
drifts the moment an entity is added. (It already had: every route below the
pattern line was renamed or de-nested in the move to the uniform surface.)

### 6.1 Uniform CRUD — every frame_core entity

Each entity in the registry (`src/application/crud/entities.ts`) is a **flat**
resource at `/{resource}` with the same five operations — there are **no nested
attempt/session routes**:

```
POST   /{resource}          create  (server assigns id/createdAt/updatedAt/version)
GET    /{resource}          list    (?limit=&offset=)
GET    /{resource}/{id}     read
PATCH  /{resource}/{id}     update  (optimistic concurrency — version bump)
DELETE /{resource}/{id}     delete
```

`{resource}` is the plural kebab name from the registry: `problems`, `agents`,
`claims`, `facts`, `evidence`, `works`, `quotations`, `citations`, `findings`,
`verifications`, `disputes`, `clauses`, `clause-status-updates`, `constructions`,
`obstructions`, `reductions`, `claim-relationships`, `formal-models`,
`frame-sessions`, `proposed-trials`, `trials`, `gate-records`, `structural-scans`,
`directions`, `status-corrections`, `resumptions`, `attack-plans`,
`review-patches`, `tooling-updates`, `archived-records`, `limitations`, … (full,
authoritative list: `/openapi.json`). So a `Trial` is `POST /trials` (with a
`problemId`, optional `proposalId`); a `GateRecord` is `POST /gate-records`; a
`ClauseStatusUpdate` is `POST /clause-status-updates`.

**Derived fields are read-only.** A `Claim` is written with `qualityStatus` /
`lifecyclePhase`; `lifecycleStatus`, `confidenceLevel`, and the public lifecycle
label are *computed* and returned on read, never accepted on write.

### 6.2 Non-CRUD endpoints (the genuine exceptions)

| Endpoint | Purpose |
|---|---|
| `GET /problems/{id}/frontier` | the **derived** frontier (computed from trials + obstructions; read-only — §3.4) |
| `GET /problems/{id}/generativeness` · `/metrics` · `/brief` | computed evaluation reads (§4) |
| `POST /problems/{id}/reasoning/extract` · `/reasoning/infer` | Phase-2 reasoning — writes *candidates*, not facts |
| `POST /canonical-triple-candidates/{id}/resolve` · `/reasoning-inferences/{id}/resolve` · `/dedup-reviews/{id}/resolve` | accept/reject advisory output before it mutates the graph |
| `POST /problems/{id}/bibliography/import` · `/sync` | Phase-4 bibliographic import |
| `GET /problems/{id}/export` · `POST /sparql` | RDF export / SPARQL (config-gated on `FUSEKI_URL`) |

Infra: `GET /healthz` (liveness), `GET /readyz` (readiness — DB + JWKS),
`GET /openapi.json`, `/docs`, `/redoc`. There is **no** `GET
/problems/{id}/confidence` route — confidence is a derived field on the problem
verdict and on `/problems/{id}/generativeness`.

The frontier endpoint is read-only because the frontier is derived from trials
(§3.4); writing it directly would violate that invariant.
