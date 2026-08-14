---
title: "ADR-0016: Epistemic Remediation Vocabulary and Resource Identity in 404s"
status: accepted
date: "2026-08-14"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-14"
---

# ADR-0016: Epistemic Remediation Vocabulary and Resource Identity in 404s

| | |
|---|---|
| **Status** | Accepted |
| **Date** | 2026-08-14 |
| **Related** | [ADR-0001](0001-agent-actionable-error-envelope.md) (the envelope), [ADR-0015](0015-agent-navigable-error-envelope.md) (which filled `law`/`rule`/`allowed` and deferred this), [ADR-0006](0006-api-evolution-policy.md) (why this is a major), [ADR-0003](0003-claim-transition-matrix.md), [ADR-0011](0011-evidence-discipline.md), [ADR-0013](0013-attention-and-scale.md), [ADR-0014](0014-contradiction-merge-and-the-flips.md) |
| **Scope** | The `Remediation` union and the shape of `not_found`. **Breaking** (major). No error class changed status. |

## 1. Context

ADR-0015 filled the envelope's machine fields but deliberately left one finding
open: **the remediation vocabulary was CRUD-shaped**. All twelve actions
described transport or record repairs, so every FRAME law violation collapsed
into `correct_field` — "set each `violations[].path` to `expected` and
resubmit".

None of these can be satisfied that way:

| refusal | what `correct_field` implies | what is actually required |
|---|---|---|
| `VRF` without qualifying evidence (C2) | edit `qualityStatus` | add an evidence row of sufficient strength |
| `VRF` without a passing verification record (C2) | edit `qualityStatus` | record that someone ran the verification |
| a premise unreviewed in this session | edit `members` | record a disposition in the acting session |
| a member quarantined by a contradiction | edit `members` | resolve the conflict (scope repair first) |
| best evidence below the declared `minStrength` | edit `qualityStatus` | add stronger evidence |
| demoting a `VRF` claim | edit `qualityStatus` | supersede it — the value can never be "corrected" |

An SDK remediation engine following the documented contract (*act on
`remediation.action`*) would loop on every one of them: it corrects the field,
resubmits, and receives the identical rejection.

Separately, the CRUD surface's twelve `not_found` sites raised
`${entity.name} not found` with no id, no JSON Pointer, and no violations, while
`create_or_fix_id` — alone among the field-carrying remediations — carried
nothing. On a route addressing several resources the agent could not tell which
id was wrong.

## 2. Decisions

### 2.1 Six epistemic actions, each with an emitting gate

```text
add_evidence         { claimId, acceptableEvidenceTypes[] }
record_verification  { claimId }
dispose_claim        { claimIds[], frameSessionId, disposition: "accepted" }
resolve_conflict     { claimIds[] }
raise_strength       { claimId, minStrength }
supersede_instead    { claimId }
```

Each names the object to act on, so the instruction is executable without
parsing `detail`.

**The governing rule: an action ships only with a gate that emits it.** A
vocabulary entry with no emitter is advertised surface that does not exist —
the same defect class as ADR-0011's "no ungated layers". Three actions from the
original plan were therefore **not** shipped:

| planned | why omitted |
|---|---|
| `supply_certificate` | `uncertifiedNegatives` is a sweep *report* field; nothing refuses an uncertified negative |
| `read_citation` | `unreadCitations` is likewise reported, never gated |
| `narrow_scope` | no statement-immutability / scope-widening gate exists to refuse a widened restatement |

`record_verification` was **added** to the plan: C2 has two halves
(`assertClaimEvidenceConsistency` and `assertClaimVerificationConsistency`) with
different fixes, and collapsing them would leave an agent guessing which one it
failed. Evidence is reported first because it is the prerequisite, so an agent
following the instructions reaches `VRF` in two deterministic steps.

`RFT` keeps `abandon` rather than `supersede_instead`: it is terminal on
`qualityStatus`, its correction is a *new claim*, and there is no move on that
row to instruct.

### 2.2 `create_or_fix_id` carries the resource and the id

```json
{ "action": "create_or_fix_id", "resource": "FrameSession", "id": "fs:missing" }
```

with a matching violation `{ path: "/frameSessionId", value: "fs:missing",
rule: "resource-exists", expected: "FrameSession" }`.

### 2.3 `Errors.notFound` takes a structured input, enforced by the compiler

`notFound({ resource, id, path?, within? })`. As with ADR-0015's `rule`
parameter, this is a compile-time constraint rather than a lint: a new 404
cannot regress to the anonymous form because the code will not build. All 57
call sites were converted. `within` preserves the enclosing scope for a nested
resource (`ApiKey 'k1' not found for Tenant 't1'`).

### 2.4 An unrouted path is not a resource

`Errors.routeNotFound({ method, path })` returns `not_found` with remediation
`abandon`. Offering `create_or_fix_id` for a path that matches no route names a
resource that does not exist.

### 2.5 `REMEDIATION_ACTIONS` is the single source of the published vocabulary

ADR-0015 derived the OpenAPI `remediation.action` enum from `ERROR_REGISTRY`.
That was correct only while every emitted action was a per-class default — it
captures 12 of the now 18, and would have made a spec-validating consumer reject
a valid envelope carrying an epistemic action. The enum and the `Remediation`
union are now both built from one exported constant.

## 3. Consequences — BREAKING (major, ADR-0006 §2.2)

| old shape | new shape | migration |
|---|---|---|
| `remediation.action` ∈ 12 values | ∈ 18 values | An exhaustive `switch` over actions must handle the six new ones, or add a default branch. Non-exhaustive consumers are unaffected. |
| `{ "action": "create_or_fix_id" }` | `{ "action": "create_or_fix_id", "resource": …, "id": … }` | Additive on the wire; a consumer with a closed schema for this member must widen it. |
| `"detail": "Claim not found"` | `"detail": "Claim 'claim:abc' not found"` | Consumers matching 404 `detail` strings must re-pin. Matching `code`/`remediation` is unaffected. |
| unrouted: `"detail": "GET /x"` | `"detail": "GET /x not found"`, remediation `abandon` (was `create_or_fix_id`) | Re-pin any assertion on the unrouted-404 body. |
| FRAME refusals: `action: "correct_field"` | the epistemic action for that law | **This is the behavioural break.** An engine that auto-retries on `correct_field` stops looping; one that only handles `correct_field` must add the new branches or it will fall through to "unhandled". |

No error class changed status: every refusal above remains `422 ER:VAL`, and
404s remain `404 ER:NFD`. The break is in the *instruction*, not the taxonomy.

## 4. Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Ship all eight planned actions | Three have no gate. Publishing them would advertise capabilities the server never emits — the defect this codebase calls an ungated layer. §2.1. |
| Keep `correct_field` and add a `hint` field | Preserves compatibility but keeps the wrong instruction as the machine contract; an engine acting on `action` still loops. A hint an agent must read as prose is what `detail` already is. |
| Model the epistemic moves as new error *classes* (`ER:EPIS`) | Consumers branch on `code` for typed error classes; adding a class breaks more consumers than extending the action union, and the refusals genuinely are validation failures. |
| Leave `notFound` free-form and lint for the anonymous shape | A lint is a guard you can ignore. The required-object form is the ADR-0015 precedent that worked. |

## 5. Verification

- `test/errors.resource-identity.test.ts` — 404 identity, nested scope, the unrouted case, and a static scan proving no bare-string `notFound` survives.
- `test/errors.epistemic-remediation.test.ts` — the published vocabulary, the OpenAPI enum equality, and each action's payload.
- `test/routes/epistemic-remediation.test.ts` — every action at the route boundary, including a three-step walk where an agent follows `add_evidence` then `record_verification` and reaches `VRF`.
- `test/routes/use-forces-disposition.test.ts`, `test/routes/conflict-events.test.ts` — `dispose_claim` and `resolve_conflict` through their real gates.
