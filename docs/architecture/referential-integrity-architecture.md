---
title: "Referential Integrity for the FRAME API — Phased Architecture Plan"
author: "Claude (Anthropic), under the system-architect skill"
date: "2026-06-05"
status: accepted
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
    Standards/citations are given in good faith; verify them independently.
  generated_by: "Claude Opus 4.8 via Claude Code (system-architect skill)"
  date: "2026-06-05"
---

# Referential Integrity for the FRAME API — Phased Architecture Plan

> **Disclaimer.** Nothing here should be taken for granted. Statements not backed
> by a verifiable reference or a real logical definition may be erroneous.
> References are cited in good faith; verify independently.

## 1. Problem restatement (42010 view: data-integrity + API-contract)

The FRAME CRUD API persists a graph of entities connected by `*Id` references
(`problemId`, `claimId`, `agentId`, `directionId`, `discharges`, `targets[]`,
`derivedFromFactIds[]`, …). The audit established that **these connections are
not enforced as a class**:

- **Hard FKs to the UUID PK** (88 columns) fire only at the database and surface
  as opaque `500 internal_error "Failed query"` — not a business error.
- **Soft references** (`directionId`, `discharges`, `supersededBy`, `parent`,
  and every `*[]` array reference) are plain `text` with **no FK, no Zod check,
  no domain helper** — any string is silently accepted.
- The error taxonomy has **no `reference_not_found`**; references are declared as
  `reqText`/`optText`/`strArrayOpt`, **indistinguishable from prose**; there is
  **no existence-gate helper**; and the pg-mem test harness **intentionally omits
  FK constraints**, so the entire failure class is invisible in CI.

The data is **LLM-authored** (PALS's Law): references arrive untrusted. A model
that emits `discharges: "D-circulant"` for a direction that does not exist, or a
`claimId` that was never created, currently produces either a 500 or a silently
dangling edge. **Absence of a verification layer for references is the
architectural omission** — this plan supplies it.

### Scope boundary

In scope: the referential contract of the `frame_core` CRUD surface (schema,
entity registry, factory, errors, test harness). Out of scope: the bibliographic
import pipeline (already has a `dropped`-edge discipline in `papers/compose.ts`)
and the reasoning/dedup engines (their references are advisory by design).

## 2. Stakeholders and concerns

| Stakeholder | Concern | Currently defended? |
|---|---|---|
| API consumer (loader, agents) | Get a clear, actionable error when a reference is wrong | **No** — 500 or silent |
| Data steward / FRAME author | The knowledge graph has no dangling edges; provenance is real | **No** — soft refs unvalidated |
| Operator | Integrity failures are observable, not hidden in 500 noise | **No** — no signal |
| Security / safety-eval owner | LLM-emitted references are validated before they mutate state | **No** — untrusted input trusted |
| Platform maintainer | One uniform, testable mechanism, not 35 bespoke checks | **No** — one ad-hoc check exists |

A concern with no stakeholder goes undefended. Here **every** concern is
currently undefended — which is why the defect persisted.

## 3. Quality attributes in tension

The decision is not "enforce or not"; it is *where, how strictly, and at what
cost*. The competing attributes (SEI quality-attribute vocabulary):

- **Integrity / correctness** ↔ **Write latency** (each existence check is a query).
- **Strictness** ↔ **Ingestion flexibility** (forward references like `dependsOn`
  and `supersededBy` may legitimately point at not-yet-created or external ids).
- **Clear errors / operability** ↔ **Implementation cost** (mapping every failure
  to a clean business error touches schema, factory, errors, and tests).
- **Guarantee strength** ↔ **Modifiability** (DB FKs are the strongest guarantee
  but the least flexible; app-layer checks are flexible but bypassable by direct
  DB writes).

The core insight that resolves the tension: **references are not homogeneous.**
Some must be strict and same-scoped; some are advisory by design. Enforcing all
identically is wrong in both directions. Hence the first decision is a taxonomy.

## 4. Architectural decisions

> **Numbering.** These are **document-scoped** decisions, labelled `RI-1…RI-5` to
> avoid collision with the repository ADR registry under
> [`docs/adr/`](../adr/) (`ADR-0001`, `ADR-0002`, …). The `reference_not_found`
> error introduced by RI-3 is the same wire class as **`ER:REF`** in
> [`docs/adr/0001-agent-actionable-error-envelope.md`](../adr/0001-agent-actionable-error-envelope.md);
> the operator-ownership premise is established by
> [`docs/adr/0002-operator-owned-codebase.md`](../adr/0002-operator-owned-codebase.md).

### RI-1: Classify every reference by an explicit enforcement policy

- Status: accepted
- Date: 2026-06-05

#### Context
The root cause of the silent/opaque failures is that references carry **no
declared semantics** — `optText` is used for "must exist in this problem" and for
"may point at a future or external id" alike. Without a policy per reference, no
uniform mechanism can be correct.

#### Options considered
- **A — One global rule (enforce all `*Id` strictly).** Pros: simple. Cons:
  breaks legitimate forward/external references (`dependsOn`, `supersededBy`),
  forcing load order that the data does not satisfy. Wrong by construction.
- **B — Leave it ad hoc.** Status quo. Cons: the audited defect.
- **C — Declarative reference taxonomy** (`STRICT` / `ADVISORY` / `EXTERNAL`)
  attached to each reference field in the entity registry. Pros: makes the
  business contract explicit and machine-checkable; lets one mechanism serve all.
  Cons: requires curating ~30 reference fields once.

#### Decision
Adopt **C**. Extend `EntityDef` with a `references` descriptor list; each entry =
`{ field, target, key, cardinality: scalar|array, policy }`. Policies:

| Policy | Meaning | On miss |
|---|---|---|
| `STRICT` | Referent must already exist (same tenant; same `problemId` where applicable) | reject `reference_not_found` |
| `ADVISORY` | May dangle (forward dep, external, future) | accept; record a warning signal |
| `EXTERNAL` | Not an internal entity (`external_id`, `source_id`) | no check |

The taxonomy is the **business definition** the audit found missing. Initial
classification (to be reviewed by the data steward — the policy is the contract):

| Reference | Target | Card. | Policy |
|---|---|---|---|
| `problemId`, `agentId`, `claimId`, `clauseId`, `addedByAgentId`, `changedByAgentId` | their entity | scalar | `STRICT` |
| `proposed_trials.directionId`, `trials.discharges` | `directions(problemId,directionId)` | scalar | `STRICT` |
| `evidence.workId`, `tooling_updates.artifact` | `works` | scalar | `ADVISORY` (may cite external/business key) |
| `derivedFromFactIds[]`, `targetClauses[]`, `trials.targets[]` | facts/clauses/claims | array | `STRICT` |
| `dependsOn[]`, `proposalId`, `parent`, `supersededBy`, `supersedes` | proposals/trials/claims | scalar/array | `ADVISORY` (forward/replacement) |
| `external_id`, `source_id` | — | scalar | `EXTERNAL` |

#### Consequences
- Positive: one contract, machine-checkable; ADVISORY references stop being
  silent *failures* and become recorded *facts* ("known dangling, by policy").
- Negative: the taxonomy must be curated and kept current as entities evolve.
- Compliance: a test asserts every `*Id`-shaped field in the registry is either
  classified or explicitly waived — no unclassified reference may merge.

### RI-2: Enforce in the application layer; back STRICT refs with DB constraints

- Status: accepted
- Date: 2026-06-05

#### Context
Two enforcement loci exist: the database (FK constraints) and the application
(the CRUD factory). Each alone is insufficient.

#### Options considered
- **A — DB FKs only.** Pros: strongest guarantee, race-free. Cons: cannot
  express business-key refs without composite FKs; **cannot FK array elements at
  all**; cannot express ADVISORY; errors are opaque `23503` → 500.
- **B — App-layer gate only.** Pros: handles arrays, business keys, ADVISORY,
  clean errors, validates LLM output (PALS). Cons: not race-proof; bypassable by
  direct DB writes; adds read queries per write.
- **C — App gate primary + DB FK backstop** (defense in depth). The gate owns
  *policy, arrays, and clean errors*; DB FKs (where a unique key exists) own the
  *last-line guarantee* and are caught + translated, never surfaced as 500.

#### Decision
Adopt **C**. The factory runs a **reference-existence gate** before insert/update
(see RI-3 mechanism); STRICT scalar refs that have a unique target also get a
DB FK; the factory catches SQLSTATE `23503` and maps it to `reference_not_found`.

#### Consequences
- Positive: clean errors *and* a hard backstop; arrays and business keys covered
  by the gate; LLM references validated at the authorization perimeter.
- Negative: extra reads per write (mitigated: one batched `IN`-query per target
  table, STRICT-only, inside the write transaction — see QAS-1).
- Compliance: every write path proven to reject a fabricated STRICT reference
  with `reference_not_found`, in tests that **model FKs** (RI-5).

### RI-3: Add `reference_not_found` to the error taxonomy + a reference resolver helper

- Status: accepted
- Date: 2026-06-05

#### Context
There is no business error for a dangling reference, and no shared helper — the
sole existence check (`ClauseStatusUpdate`) is bespoke.

#### Decision
1. Add `DomainError` code **`reference_not_found`** (HTTP 422; or 409 if you
   prefer "conflict with current state" — 422 chosen: the *request body* names a
   non-existent referent, which is invalid input). This is wire class **`ER:REF`**
   in the error registry — see
   [`docs/adr/0001-agent-actionable-error-envelope.md`](../adr/0001-agent-actionable-error-envelope.md)
   §2.2 and Appendix A.2, which is the single source of truth for the class,
   `retryable`, and the `create_referent` remediation. RI-3 supplies the
   domain-layer *gate* that raises it.
2. Add a domain helper `assertReferencesExist(entity, data, tx)` that reads the
   entity's `references` descriptors, batches existence checks per target table
   (STRICT only), and throws `reference_not_found` naming `{field, value, target}`.
   ADVISORY misses return a structured warning (logged + optionally surfaced).
3. Map PG `23503` in the factory's catch path to the same error.

#### Consequences
- Positive: uniform, named failure; self-documenting references; the bespoke
  `ClauseStatusUpdate` check folds into the general helper.
- Negative: one new error code to document in OpenAPI for every write op.
- Compliance: OpenAPI `422` responses list `reference_not_found`; a contract test
  asserts the code is emitted, not `internal_error`.

### RI-4: De-island the `Direction` entity with a composite business-key FK

- Status: accepted
- Date: 2026-06-05

#### Context
`directions` already has `uniqueIndex(problemId, directionId)`, yet **nothing
references it** — `trials.discharges` and `proposed_trials.directionId` are loose
`text`. The first-class entity for "attack avenue" is a referential island; this
is precisely why the trial→direction connection (the subject of the prior
inspection) could never be enforced.

#### Decision
Add composite FKs `(problemId, directionId) → directions(problemId, directionId)`
for `proposed_trials` and (nullable, `ON DELETE SET NULL`) for `trials.discharges`.
This is the DB backstop for the STRICT classification in RI-1.

#### Consequences
- Positive: the trial→avenue→frontier chain becomes a real, enforced edge; the
  frontier can be *computed* from `discharges` per the model, not authored.
- Negative: directions must load before trials/proposals (already true in the
  loader order); existing dangling rows must be reconciled before the migration.
- Compliance: a test inserts a trial with an unknown `discharges` and asserts
  `reference_not_found` (gate) and, at the DB, a constraint violation.

### RI-5: The test harness must model FK constraints

- Status: accepted
- Date: 2026-06-05

#### Context
`httpHarness.ts` intentionally omits FK/CHECK constraints, so the entire
dangling-reference class is **invisible in CI**. Any fix without this regresses
silently the next time someone adds a reference.

#### Decision
Teach the pg-mem harness to model FK constraints **for tables under referential
test** (incrementally; full modeling is risky given pg-mem limitations). Add a
dedicated referential-integrity regression suite that runs against this mode.

#### Consequences
- Positive: the gate and FKs are actually exercised; regressions fail loudly.
- Negative: some existing tests seed rows that violate FKs (they rely on the
  no-FK leniency); these must be fixed or scoped out of the FK-modeling path.
- Compliance: the referential suite is a required CI gate.

## 5. Quality-attribute scenarios (SEI template)

**QAS-1 — Write latency under the existence gate**
```
Source:          API consumer performing a bulk load
Stimulus:        POST an entity with K strict references across T target tables
Environment:     Normal load, single write transaction
Artifact:        CRUD factory reference gate
Response:        Validate all references before insert
Response measure: ≤ T batched SELECT…WHERE id = ANY($1) queries (NOT K);
                  added latency bounded by T index lookups, not K round-trips
```

**QAS-2 — Clear error on a fabricated reference**
```
Source:          LLM-authored payload
Stimulus:        POST evidence with claimId that does not exist
Environment:     Normal
Artifact:        Reference gate + error mapper
Response:        Reject before write
Response measure: HTTP 422, code=reference_not_found, body names field "claimId",
                  the offending value, and target "claims"; zero 500s
```

**QAS-3 — Advisory reference tolerated, recorded**
```
Source:          Forward-planning agent
Stimulus:        POST a proposed-trial whose dependsOn names a future proposal
Environment:     Normal
Artifact:        Reference gate (ADVISORY policy)
Response:        Accept the write; emit a structured "dangling-advisory" signal
Response measure: HTTP 201; one observability event {field, value, policy:ADVISORY};
                  no error
```

## 6. Trade-off matrix (enforcement locus)

| Quality attribute | A: DB FK only | B: App gate only | **C: Gate + FK backstop (chosen)** |
|---|---|---|---|
| Integrity guarantee | High | Medium (bypassable) | **High** |
| Array references | **Impossible** | Yes | **Yes** |
| Business-key references | Composite FK only | Yes | **Yes** |
| ADVISORY policy | No | Yes | **Yes** |
| Error clarity | Poor (500) | Good | **Good** |
| Write latency cost | None | +T queries | +T queries |
| LLM-input validation | At DB only | At perimeter | **At perimeter + DB** |
| Build cost (TCO) | M | M | **L** |
| Reversibility | Migration to undo | Code-only | Code + migration |

## 7. Phased / tiered plan

Each tier is independently shippable and leaves the system better than it found
it. Complexity uses XS–XL (no time estimates, per project rule). Tiers 0–2 are
the load-bearing fixes; 3–6 harden and de-risk.

### Tier 0 — Vocabulary & primitives *(complexity: S)*
**Goal:** the words and types the rest depends on.
- Add `reference_not_found` to `DomainError` + OpenAPI `422` for write ops.
- Add the `references` descriptor type to `EntityDef` (no behavior yet).
- Add the `assertReferencesExist` helper signature + unit-tested pure core
  (given existing-id sets, decide pass/`reference_not_found`/advisory-warn).
- **Exit criteria:** helper unit tests green; error code documented; no behavior
  change to live writes yet. **Depends on:** nothing.

### Tier 1 — Classify references (the contract) *(complexity: M)*
**Goal:** RI-1 taxonomy populated and guarded.
- Curate `references` for all 36 entities (STRICT/ADVISORY/EXTERNAL).
- Add a registry test: every `*Id`/`*Ids`-shaped field is classified or waived.
- **Exit criteria:** 100% of reference fields classified; the "unclassified
  reference" test fails on any new unclassified field. **Depends on:** Tier 0.

### Tier 2 — Activate the gate for STRICT scalar references *(complexity: M)*
**Goal:** the audited 500s and silent misses become clean `reference_not_found`.
- Wire `assertReferencesExist` into the factory create/update path (batched
  `IN`-query per target table, inside the transaction).
- Catch SQLSTATE `23503` → `reference_not_found` (covers any FK not yet gated).
- Fold the bespoke `ClauseStatusUpdate` check into the general helper.
- **Exit criteria:** QAS-2 test green; the loader's `claims` failures become 422
  with a named field, not 500. **Depends on:** Tier 1.

### Tier 3 — STRICT array references *(complexity: M)*
**Goal:** `derivedFromFactIds[]`, `targetClauses[]`, `targets[]` validated.
- Extend the gate to array cardinality (each element must resolve; one batched
  query per target). Report the first/aggregated missing elements.
- **Exit criteria:** posting a fact with a bogus `derivedFromFactIds` element →
  `reference_not_found` naming the element. **Depends on:** Tier 2.

### Tier 4 — DB backstop + de-island Direction *(complexity: M)*
**Goal:** RI-4 composite FKs; hard guarantee under the gate.
- Migration: composite FK `proposed_trials(problemId,directionId)` and nullable
  `trials.discharges` → `directions`; reconcile/registry-check existing rows first.
- **Exit criteria:** DB rejects a dangling `discharges`; gate already did so with
  a clean error. **Depends on:** Tier 2; data reconciliation.

### Tier 5 — Harness models FKs + regression suite *(complexity: L)*
**Goal:** RI-5 — make the class visible in CI.
- Add an opt-in FK-modeling mode to the pg-mem harness; migrate seed rows that
  rely on FK-leniency; author the referential-integrity regression suite.
- **Exit criteria:** referential suite is a required gate; a deliberately
  dangling reference fails CI. **Depends on:** Tiers 2–4.

### Tier 6 — Typed references & advisory observability *(complexity: M, optional)*
**Goal:** developer-facing clarity and ADVISORY signal (QAS-3).
- A branded `ref(target, key)` Zod helper so reference fields read as references,
  not `optText`; emit a structured event for ADVISORY dangling refs (operator
  signal, not an error).
- **Exit criteria:** new reference fields are self-documenting; ADVISORY misses
  produce one observability event. **Depends on:** Tier 1.

```mermaid
graph LR
  T0[Tier 0: vocabulary + helper] --> T1[Tier 1: classify refs]
  T1 --> T2[Tier 2: STRICT scalar gate]
  T2 --> T3[Tier 3: STRICT array gate]
  T2 --> T4[Tier 4: composite FK / de-island Direction]
  T2 --> T5[Tier 5: harness FKs + regression suite]
  T3 --> T5
  T4 --> T5
  T1 --> T6[Tier 6: typed refs + advisory signal]
```

## 8. Risks and mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| Gate adds write latency on bulk loads | Med | Batch one `IN`-query per target table (QAS-1), STRICT-only; not per-reference |
| Existing live/test data has dangling STRICT refs | High | Tier 1 registry + a one-off audit query before Tier 4 migration; reconcile or downgrade to ADVISORY with recorded reason |
| Misclassifying a forward ref as STRICT breaks ingestion | Med | Default ambiguous refs to ADVISORY; promote to STRICT only with steward sign-off |
| pg-mem cannot model all FK semantics | Med | Incremental FK modeling scoped to tables under test (RI-5), not global |
| Historical `src/generated` path mistaken for automation ownership | Med | Treat `src/generated/db/schema.ts` as the operator-maintained canonical schema; automated tooling must read from it or produce reviewed patches, not overwrite it |
| Race: referent deleted between gate check and insert | Low | DB FK backstop (Tier 4) closes the window for STRICT refs with a unique target |

## 9. Connection to the AI-agent dimension

References in this system are an **authorization-perimeter** concern: the CRUD
write path is where untrusted, LLM-emitted ids become persisted edges. The gate
(Tier 2–3) is the deterministic façade that validates model output before it
mutates the graph — the same role an eval/verification layer plays for stochastic
output generally (PALS's Law, project CLAUDE.md). ADVISORY observability (Tier 6)
is the feedback signal: a rising rate of dangling advisory references is an
early indicator of a misaligned producing agent, surfaced without blocking it.

## 10. Recommendation

Ship **Tiers 0–2** as the foundation: they convert every silent or opaque
connection failure into a clear, named, enforced `reference_not_found`, and they
directly clear the audited `claims`/reference 500s. Tiers 3–5 harden it (arrays,
DB backstop, CI visibility); Tier 6 is quality-of-life. Do **not** attempt a
single big-bang "enforce everything" change — it would break the legitimately
advisory references and force load orders the data does not satisfy. The taxonomy
(Tier 1) is the linchpin; everything else is mechanism.

## References — verify independently

- ISO/IEC/IEEE 42010:2011, *Systems and software engineering — Architecture
  description* (stakeholders, concerns, viewpoints, views).
- Bass, Clements, Kazman, *Software Architecture in Practice*, 4th ed.,
  Addison-Wesley, 2021 (quality-attribute scenarios; ATAM).
- M. Nygard, *Release It!*, 2nd ed., Pragmatic Bookshelf, 2018 (ADR format).
- E. Evans, *Domain-Driven Design*, Addison-Wesley, 2003 (aggregates, bounded
  contexts, anti-corruption layers — the aggregate-boundary reasoning behind the
  STRICT/ADVISORY split).
- PostgreSQL documentation, *Error Codes* — SQLSTATE `23503` `foreign_key_violation`.
- Project `CLAUDE.md` (PALS's Law — LLM output must be verified) and
  `static/refs/human-readable/frame-vocabulary.md` (FRAME entity/reference semantics).
