---
title: "ADR-0001: Agent-Actionable Error Envelope (ER:* / Invariant C7)"
status: accepted
date: "2026-06-05"
deciders: ["FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
    Standards and citations are given in good faith; verify them independently.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-05"
---

# ADR-0001: Agent-Actionable Error Envelope (`ER:*` / Invariant C7)

> **Disclaimer.** Nothing here should be taken for granted. Statements not backed
> by a verifiable reference or a real logical definition may be erroneous.
> Standards are cited in good faith; verify independently.

| | |
|---|---|
| **Status** | Accepted (2026-06-05) |
| **Readiness** | Implementation-ready — Appendix A (§7) is the normative contract; Phase 1 can start with no open decisions |
| **Date** | 2026-06-05 |
| **Invariant** | C7 (FRAME vocabulary §10 *Roots & enforced invariants*) |
| **Vocabulary** | [`static/refs/human-readable/frame-vocabulary.md`](../../static/refs/human-readable/frame-vocabulary.md) §12 (`ER:*`, currently *proposed*) |
| **Related** | [`docs/architecture/referential-integrity-architecture.md`](../architecture/referential-integrity-architecture.md) (the `STRICT`/`ADVISORY` reference policy that raises `ER:REF`); [ADR-0015](0015-agent-navigable-error-envelope.md) **refines this envelope** — it populates `law`, makes `violations[].rule` a compiler-enforced stable id, adds `violations[].allowed[]`, and fixes the classification of upstream failures. No class defined here changed status. |
| **Scope** | Every rejected write on the FRAME CRUD/command API |

---

## 1. Context

The FRAME API persists an LLM-authored entity graph. Under **PALS's Law**
(`CLAUDE.md`) every write is **untrusted, incomplete, and unverified by default**:
the producer is a human or an LLM that statistically emits omissions, dangling
references, and schema violations. The system's job is not only to *reject* a bad
write but to tell the producer **what to fix, in machine terms**, so it can
self-correct deterministically.

The current error path does not do this. `DomainError(errorClass, message)`
([`src/generated/errors.ts`](../../src/generated/errors.ts)) is serialized by
`handleError` → `sendProblem`
([`src/generated/problem.ts`](../../src/generated/problem.ts)) into an RFC 9457
`application/problem+json` body of exactly four fields:

```jsonc
{ "type": "...", "title": "validation_failed", "status": 422, "detail": "<prose>" }
```

The only field that distinguishes one failure from another in a machine-stable
way is `title`, and the *actionable* information lives entirely in `detail` —
free prose. Two concrete failure modes surfaced this gap during the unified-fixture
load (see [`docs/architecture/referential-integrity-architecture.md`](../architecture/referential-integrity-architecture.md) §1):

1. **Opaque `500` on a broken hard FK.** A bad `*Id` fires only at the database
   and surfaces as `500 internal_error "Failed query"` — indistinguishable from a
   genuine server fault. An agent cannot tell "I sent a bad reference" from "the
   server is down."
2. **Silent acceptance of a dangling soft reference.** `directionId`,
   `discharges`, `derivedFromFactIds[]`, etc. are plain `text` with no FK, no Zod
   check, and no domain helper — any string is accepted. The producer gets `201`
   and never learns the reference is dead.

In both cases the producer **cannot detect or repair the failure** from the
response. That is an architectural omission (PALS's Law: absence of an actionable
failure contract is a design defect, not a runtime accident), not a wording
problem.

### Decision drivers

- **D1 — Determinism for an untrusted producer.** An agent must branch on a
  *stable code*, never parse prose. Wording must be free to change without
  breaking consumers.
- **D2 — Repairability.** The response must name the *next action* (e.g. "create
  this referent, then retry"), not merely the violation.
- **D3 — Standards compliance.** Stay on RFC 9457 `application/problem+json` so
  generic HTTP tooling keeps working; extend, do not replace.
- **D4 — Minimal new surface.** Reuse the existing `ERROR_TAXONOMY` and the
  existing wire classes; add the smallest possible delta.
- **D5 — Honesty (no silent truncation).** A failure the server chooses not to
  enforce (an `ADVISORY` reference) must be *signalled*, not hidden.

---

## 2. Decision

Adopt **invariant C7**: every rejected write returns exactly one **Error
envelope** — RFC 9457 `application/problem+json` **plus FRAME extensions** — whose
machine-readable fields let an untrusted producer self-correct without parsing
prose.

**The agent contract is one rule:** *branch on `code`, act on
`remediation.action`, retry iff `retryable`.* `detail`/`title` are for the human
reviewer; `code` + `law` + `remediation` are the machine contract.

### 2.1 Envelope schema

| Field | Source | Meaning |
|---|---|---|
| `type`, `title`, `status`, `detail`, `instance` | RFC 9457 base | `instance` = request/trace id, for the human and log correlation |
| `code` ∈ `ER:*` | **new** | the stable machine class — the *only* field an agent branches on; stable across wording changes |
| `retryable` | **new to the body** (computed from the registry) | may the *same* request succeed later unchanged? |
| `retryAfter` | **new** | seconds; present for `ER:RATE` and other backoff classes |
| `law` | **new** | the FRAME invariant violated (`C2`, `C5`, `C7`, `reference-policy:STRICT`, …) |
| `violations[]` | **new** | one per offending field: `path` (JSON Pointer), `value`, `rule`, `expected` (allowed set / format / **target resource** for references), and for references `policy` ∈ {`STRICT`, `ADVISORY`} |
| `remediation` | **new** | a discriminated next-step keyed by `action` (table below); the agent performs it, then retries iff `retryable` (or once the named precondition holds) |

### 2.2 `ER:*` taxonomy

`code` · wire class · HTTP · `retryable` · `remediation.action` → agent behaviour.
Wire classes already present in `ERROR_TAXONOMY` are marked **(existing)**; the
single new wire class is marked **(new)**.

| `code` | wire class | HTTP | retry | `remediation.action` → what the agent does |
|---|---|---|:--:|---|
| `ER:VAL` | `validation_failed` (existing) | 422 | no | `correct_field` — set each `violations[].path` to `expected`; resubmit |
| `ER:REF` | `reference_not_found` **(new)** | 422 | no\* | `create_referent` — create the entity in `violations[].expected` whose key is `violations[].value`, **then** retry (\*retryable once it exists) |
| `ER:NFD` | `not_found` (existing) | 404 | no | `create_or_fix_id` — addressed resource absent; create it or correct the path id |
| `ER:VER` | `version_conflict` (existing) | 409 | yes | `reread_retry` — GET current, reapply onto the new `version`, resubmit |
| `ER:DUP` | `duplicate_resource` (existing) | 409 | no | `use_existing` — a dedup-equal row exists (`remediation.id`); adopt it, do **not** recreate |
| `ER:IDM` | `idempotency_conflict` (existing) | 409 | no | `new_idempotency_key` — same key, different body; mint a fresh key or reconcile the body |
| `ER:PRE` | `precondition_failed` (existing) | 412 | no | `reread_retry` — refetch, re-send with the current precondition |
| `ER:STATE` | `invalid_state_transition` (existing) | 409 | no | `legal_transition` — read current state; choose one of `remediation.allowed[]` |
| `ER:RATE` | `rate_limited` (existing) | 429 | yes | `wait_retry` — sleep `retryAfter` s; resubmit |
| `ER:AUTH` | `unauthorized` (existing) | 401 | no | `reauthenticate` — refresh/correct credentials |
| `ER:FBD` | `forbidden` (existing) | 403 | no | `escalate` — insufficient role; do not retry as-is |
| `ER:EXT` | `external_service_failed` (existing) | 502 | yes | `backoff_retry` — exponential backoff |
| `ER:NIMP` | `not_implemented` (existing) | 501 | no | `abandon` — unsupported operation |
| `ER:INT` | `internal_error` (existing) | 500 | no | `escalate` — server fault; retry at most once, then report `instance` |

`ER:REF` is the load-bearing addition: it converts the two failure modes the
fixture load hit (an FK `500` and a silent dangling reference) into one
instruction — *create the named referent, then retry.*

### 2.3 Canonical example — a reference that does not resolve

```json
{
  "type": "https://errors.example/reference_not_found",
  "title": "reference_not_found",
  "status": 422,
  "code": "ER:REF",
  "retryable": false,
  "law": "reference-policy:STRICT",
  "instance": "req_01J8Z...",
  "detail": "evidence.claimId 'claim:reduction' does not resolve to a claim",
  "violations": [
    { "path": "/claimId", "value": "claim:reduction", "rule": "reference-exists",
      "expected": "claims", "policy": "STRICT" }
  ],
  "remediation": { "action": "create_referent", "resource": "claims",
                   "businessKey": "claim:reduction", "then": "retry" }
}
```

A producing agent reads `code: "ER:REF"` → `remediation.action: "create_referent"`
→ `POST /claims` for `claim:reduction` → retries the original write. No prose is
parsed; the loop is deterministic. `ADVISORY`-policy references never raise
`ER:REF`; they succeed and emit a separate dangling-advisory signal (an operator
metric, not an agent error) — satisfying D5.

### 2.4 Consistency architecture — one registry (DRY), derived everywhere (SOLID)

The envelope contract is worthless if the **set of error classes** drifts between
the code, the OpenAPI document, and vocabulary §12. Today the same taxonomy is
hand-restated in ≥5 places that must be kept in lockstep by eye:

- the `ErrorClass` string union ([`errors.ts`](../../src/generated/errors.ts) line 1)
  — a hand-typed copy of the keys;
- `ERROR_TAXONOMY` (status + retryable) in the same file;
- per-operation error responses in [`openapi.ts`](../../src/generated/openapi.ts);
- `errorRefs`/`writeErrors`/`readErrors` in
  [`register.ts`](../../src/application/crud/register.ts), which hardcode HTTP
  codes per route;
- the `ER:*` table in vocabulary §12.

> **Ownership note.** `problem-studio` is **fully operator-maintained** (see
> [ADR-0002](0002-operator-owned-codebase.md)); `src/generated/**` is a historical
> path name, not a generator boundary — ordinary hand-owned source with no
> regeneration cycle and no `spec.json` source of truth. The fix is therefore
> *consolidation in code*, not "edit a spec and regenerate." Edits to these files
> are durable.

**Decision: one registry record per error class is the single source of truth;
every other representation is a projection of it.** This is the architecture that
*operates* the consistency — without it, C7 is a contract no mechanism enforces.

```ts
// errors.ts — THE registry. One row per class; all columns the contract needs.
export const ERROR_REGISTRY = {
  validation_failed:        { code: "ER:VAL",   status: 422, retryable: false, remediation: "correct_field",     law: null },
  reference_not_found:      { code: "ER:REF",   status: 422, retryable: false, remediation: "create_referent",   law: "reference-policy:STRICT" },
  not_found:                { code: "ER:NFD",   status: 404, retryable: false, remediation: "create_or_fix_id",  law: null },
  version_conflict:         { code: "ER:VER",   status: 409, retryable: true,  remediation: "reread_retry",      law: null },
  // … one row per class, exactly the §12 table …
} as const;

// Everything below is DERIVED — never hand-restated:
export type ErrorClass = keyof typeof ERROR_REGISTRY;                 // kills the union duplication
export type ErrorCode  = (typeof ERROR_REGISTRY)[ErrorClass]["code"];
export const ERROR_TAXONOMY = /* projection: {status, retryable} */;  // back-compat view
export const WIRE_TO_CODE   = /* projection: class → code */;          // not a parallel map
```

**Derivations (DRY):**
1. `ErrorClass` = `keyof typeof ERROR_REGISTRY` — the hand-typed union (errors.ts:1) is deleted.
2. `ERROR_TAXONOMY`, `WIRE_TO_CODE`, and the per-class `code`/`remediation`/`law`
   defaults are projections of the registry — no second map.
3. The OpenAPI `ProblemDetails` schema and each operation's error responses are
   produced by a single projector in `register.ts` that iterates the registry,
   replacing the hardcoded `errorRefs`/`openapi.ts` literals.

**Typed error factories (SOLID — SRP/OCP/DIP):** throw sites never call
`new DomainError(string, dict)`; they call one factory per class that fills the
registry-derived fields and takes only the per-instance data:

```ts
// Constructor stays backward-compatible: (errorClass, message?, extra?).
// Existing `new DomainError(class, "msg")` call sites are untouched; factories
// add the optional structured `extra`. Full types in Appendix A.
export const Errors = {
  referenceNotFound: (v: { field: string; value: string; target: string }) =>
    new DomainError("reference_not_found", `${v.field} '${v.value}' does not resolve to a ${v.target}`, {
      violations: [{ path: `/${v.field}`, value: v.value, rule: "reference-exists", expected: v.target, policy: "STRICT" }],
      remediation: { action: "create_referent", resource: v.target, businessKey: v.value, then: "retry" },
      law: "reference-policy:STRICT",
    }),
  // … one factory per class …
};
```

- **SRP** — three separated responsibilities: the *registry* (data, `errors.ts`),
  the *serializer* (transform, `problem.ts` — one function, no per-class `switch`),
  the *factories* (construction policy). `register.ts` projects the registry into
  the contract surface.
- **OCP** — adding a class is **one registry row + one factory**; the type union,
  taxonomy, code map, OpenAPI surface, and serializer all follow with zero further
  edits. No multi-site change.
- **DIP/LSP** — call sites depend on the `Errors` abstraction, not on an
  ad-hoc `DomainError(string, dict)` literal, so envelopes cannot drift per site.

**The consistency is enforced by tests, not by discipline:**
- a compile-time check that `ErrorClass` ≡ `keyof ERROR_REGISTRY`;
- a test asserting the OpenAPI error set equals the registry projection;
- a **drift test** asserting the registry's `code` column equals the `ER:*` table
  parsed from [`static/refs/human-readable/frame-vocabulary.md`](../../static/refs/human-readable/frame-vocabulary.md)
  §12 — so code and vocabulary cannot disagree silently;
- a test asserting every `DomainError` thrown in `src/` uses a registry class.

---

## 3. Consequences

### Positive
- **Deterministic self-repair (D1, D2).** An LLM producer closes the
  write→reject→fix→retry loop with no prose parsing — the core PALS requirement at
  the write boundary.
- **The two fixture failure modes become one instruction (`ER:REF`).** Opaque FK
  `500`s and silent dangling references both collapse into "create the referent,
  then retry."
- **Standards-preserving (D3).** Generic RFC 9457 clients ignore the FRAME
  extension keys and keep working; the base fields are unchanged.
- **Small delta (D4).** Thirteen of the fourteen `ER:*` codes reuse wire classes
  already in `ERROR_TAXONOMY` (13 entries); only `reference_not_found` (`ER:REF`)
  is a new wire class.
- **Auditable.** `law` ties every rejection to the invariant it enforces (C2, C5,
  C7, reference policy), so a rejection is traceable to a rule, not a one-off.

### Negative / costs
- **Throw sites migrate to typed factories.** The `violations`/`remediation`
  payloads come from the `Errors` factories (§2.4), not from each call site
  hand-assembling a dict. Until a site migrates it falls back to the registry
  default (envelope with `code` + `retryable`, empty `violations`) — degraded, not
  broken. The factories are the SOLID guard that prevents per-site drift.
- **One-time registry consolidation.** Folding five hand-restated representations
  (§2.4) into one registry + projections is a refactor that touches `errors.ts`,
  `problem.ts`, `register.ts`, and the `openapi.ts` literals — paid once, then the
  drift tests keep it true.
- **The reference-existence gate is a prerequisite for `ER:REF`.** Without the
  STRICT/ADVISORY enforcement from the companion doc, `ER:REF` has nothing to
  raise. This ADR depends on, and should land after or with, that gate.
- **Test-harness gap.** The pg-mem harness intentionally omits FK constraints
  ([`test/_helpers/httpHarness.ts`](../../test/_helpers/httpHarness.ts)), so the
  hard-FK failure class is invisible in CI. `ER:REF` must be raised at the
  **domain layer** (an explicit existence check), not relied upon from the DB, or
  the harness will not exercise it.

### Neutral
- The OpenAPI `ProblemDetails` schema gains optional properties and its error
  responses become a projection of `ERROR_REGISTRY` (§2.4) rather than hand-listed
  literals — same surface, single source.

---

## 4. Implementation plan (phased, TDD per `CLAUDE.md`)

Each phase is independently shippable; write the failing test first.

**Phase 1 — Registry + envelope plumbing (no behavior change yet).**
- Build the **single `ERROR_REGISTRY`** (§2.4) in
  [`src/generated/errors.ts`](../../src/generated/errors.ts): one row per class
  (`code`, `status`, `retryable`, `remediation`, `law`), including the new
  `reference_not_found`. Derive `ErrorClass = keyof typeof ERROR_REGISTRY`
  (deleting the hand-typed union), and derive `ERROR_TAXONOMY` + `WIRE_TO_CODE` as
  projections — do **not** add parallel maps.
- Extend `DomainError` with optional `violations`, `remediation`, `law`,
  `retryAfter`; `code`/`status`/`retryable` are registry lookups, not literals.
- Add the **typed `Errors` factory module** (§2.4) — one constructor per class.
  Migrate existing `new DomainError(...)` call sites to it incrementally; a
  registry-default keeps un-migrated sites valid (code + retryable, empty
  `violations`).
- Extend `sendProblem`/`handleError` in
  [`src/generated/problem.ts`](../../src/generated/problem.ts) to emit `code`,
  `retryable`, and (when present) `law`, `violations`, `remediation`, `retryAfter`,
  and `instance` (from the request id). Bare throws still produce a valid envelope.
- **Decompose validation errors into `violations[]`.** Map `ZodError.issues`
  (`issue.path` → JSON Pointer, `issue.message`, `issue.code`) and the domain-rule
  error arrays (currently `join("; ")` at e.g.
  [`factory.ts`](../../src/application/crud/factory.ts) for claim-state, evidence,
  DAG, and verdict laws) into structured `violations[]`. Without this, `ER:VAL`'s
  `correct_field` remediation has no `path`/`expected` to act on — the taxonomy
  promises a contract the body cannot honor.
- **Cover the non-`DomainError` send paths.** The catch-all 404 handler in
  [`src/generated/buildApp.ts`](../../src/generated/buildApp.ts) builds
  `problem+json` directly; route it through the same serializer so it carries
  `code: "ER:NFD"`.
- **Framework client errors are carved out (decided).** `FST_ERR_CTP_*` → 400/415
  are *transport*-level (malformed body, wrong content-type), not domain
  rejections; they keep their current `title` (e.g. `bad_request`) and carry **no
  `code`**. The C7 guarantee is therefore: *every **domain** rejection
  (`DomainError`) returns an envelope with a `code`.* This avoids inventing an
  `ER:*` class that vocabulary §12 does not own. A follow-up may propose
  `bad_request → ER:BAD` to §12; until then the registry and §12 stay in sync and
  the drift test (§2.4) passes. The serializer asserts this carve-out explicitly
  (a non-`DomainError` 4xx is the *only* path that omits `code`).
- Tests: every `ER:*` class serializes with its `code` + `retryable`; a Zod
  failure yields a populated `violations[]`; the 404 path carries `ER:NFD`; RFC
  9457 base fields unchanged.

**Phase 2 — `ER:REF` at the domain layer.**
- Add a reference-existence gate helper (per
  [`docs/architecture/referential-integrity-architecture.md`](../architecture/referential-integrity-architecture.md))
  that, on a STRICT reference miss, throws
  `DomainError("reference_not_found", …)` with a populated `violations[]` and a
  `create_referent` remediation.
- Wire it into the CRUD write path in
  [`src/application/crud/factory.ts`](../../src/application/crud/factory.ts) before
  insert/update **and into the bespoke command handlers**
  ([`src/generated/handlers/commands/*`](../../src/generated/handlers/commands/) —
  `CommitSession`, `ResolveQuestion`, etc.), which today throw bare `not_found`
  and, in 2 of 5 cases, skip the `problemId` existence check entirely. They share
  the central `handleError` path, so Phase 1's envelope already reaches them; this
  step gives them the *reference gate* so the scope ("CRUD **and** command API")
  is actually met, not just claimed.
- Tests (PALS — exercised at the domain layer so the pg-mem harness covers them):
  a write with a dangling STRICT reference returns the canonical `ER:REF`
  envelope; an `ADVISORY` reference succeeds and emits the dangling-advisory
  signal; a command-handler write with a bad reference returns `ER:REF`, not a
  bare `not_found`.

**Phase 3 — Discriminated remediations for the existing classes.**
- Populate `remediation` for `ER:VER` (`reread_retry`), `ER:DUP` (`use_existing`
  with `remediation.id`), `ER:STATE` (`legal_transition` with
  `remediation.allowed[]`), `ER:RATE` (`wait_retry` with `retryAfter`).
- Tests: each class returns its `remediation.action`.

**Phase 4 — Contract surface (projected from the registry) + drift tests.**
- Replace the hardcoded error literals in
  [`register.ts`](../../src/application/crud/register.ts) (`errorRefs`/`writeErrors`/
  `readErrors`) and [`openapi.ts`](../../src/generated/openapi.ts) with a single
  projector that derives the `ProblemDetails` schema (incl. the FRAME extension
  properties) and each operation's error responses **from `ERROR_REGISTRY`** (§2.4).
- Add the **drift tests** (§2.4): `ErrorClass ≡ keyof ERROR_REGISTRY`
  (compile-time); OpenAPI error set ≡ registry projection; registry `code` column ≡
  the `ER:*` table parsed from vocabulary §12; every `DomainError` thrown in `src/`
  uses a registry class. These are what *operate* the consistency.
- This ADR is **Accepted** — the decision is approved and implementation may
  proceed. Flip the vocabulary §12 *spec* status `proposed → accepted` once Phases
  1–3 ship and the drift test (A.7) is green (the spec is marked stable when it is
  actually enforced, not when the decision is taken).

### Definition of done
- A single `ERROR_REGISTRY` is the source of truth; `ErrorClass`, `ERROR_TAXONOMY`,
  `WIRE_TO_CODE`, and the OpenAPI error surface are all derived from it.
- Throw sites use the typed `Errors` factories; the drift tests (§2.4) are green
  and run in CI.
- Every `ER:*` code has a serialization test.
- `ER:REF` has a domain-layer test that passes under the pg-mem harness.
- A `validation_failed` response carries a populated `violations[]`.
- The catch-all 404 path carries `code: "ER:NFD"`.
- Coverage gate (90/90/90) holds; `npm run test:coverage` green.

### Scope coverage — what this plan reaches, and what it does not

The scope line ("every rejected write on the CRUD/command API") is met **only
after** the additions above land. Audited boundaries:

- **In scope, covered:** the uniform CRUD surface
  ([`factory.ts`](../../src/application/crud/factory.ts)) — envelope (Phase 1),
  `ER:REF` reference gate (Phase 2), discriminated remediations (Phase 3).
- **In scope, covered by the amendments above:** the bespoke command handlers
  ([`handlers/commands/*`](../../src/generated/handlers/commands/)) — they inherit
  the envelope via the shared `handleError`, and Phase 2 now extends the reference
  gate to them.
- **Boundary, decided (carve-out):** framework/transport client errors
  (`FST_ERR_CTP_*` → 400/415) carry **no `ER:*` code** by design (Phase 1). The C7
  guarantee is scoped to *domain* rejections (`DomainError`), not malformed-HTTP
  rejections. Re-classifying them is a future §12 proposal (`ER:BAD`), not a
  blocker.
- **Out of scope (named, not hidden):** read/query handlers
  ([`handlers/queries/*`](../../src/generated/handlers/queries/)) return an empty
  result set for a non-existent `problemId` rather than `404`/`422`. That is a
  *read*-side integrity gap, outside "every rejected **write**," and belongs to
  the referential-integrity plan, not this envelope ADR. Flagged so it is not
  mistaken for covered.
- **Dependency:** `ER:REF` cannot be raised without the STRICT/ADVISORY reference
  gate from [`docs/architecture/referential-integrity-architecture.md`](../architecture/referential-integrity-architecture.md);
  this ADR lands with or after that work.

> **Note — ADR numbering.** This file is the registry ADR `docs/adr/0001`
> (`docs/adr/0002` is operator ownership). The companion referential-integrity
> plan's internal decisions are scoped as `RI-1…RI-5` (not `ADR-000N`) precisely
> to avoid collision with this registry. If any RI-decision is promoted to the
> `docs/adr/` registry, give it the next free registry number.

---

## 5. Alternatives considered

| Alternative | Why rejected |
|---|---|
| **Keep plain RFC 9457 (`type`/`title`/`status`/`detail`)** | Status quo. Actionable data lives in prose `detail`; an agent must parse English to repair — fails D1/D2. The fixture failures are unrepairable. |
| **Encode everything in `detail` as structured text** | Still prose; brittle to wording, no stable contract — fails D1. |
| **Per-route bespoke error shapes** | No single contract for the producer; every route a special case — fails D1/D4, and breaks the "one rule" agent loop. |
| **Adopt gRPC `google.rpc.Status` / `ErrorInfo` wholesale** | Strong model, but off the existing HTTP+`problem+json` stack; large surface for little gain over a scoped extension — fails D3/D4. |
| **Rely on database FKs to raise reference errors** | The hard-FK path produces opaque `500`s and the pg-mem harness omits FKs, so the class is untestable in CI — fails D2 and the DoD. `ER:REF` must be a domain-layer check. |

---

## 6. References

- RFC 9457 — *Problem Details for HTTP APIs* (obsoletes RFC 7807).
  <https://www.rfc-editor.org/rfc/rfc9457> — base envelope this decision extends.
- FRAME vocabulary §12 (`ER:*`, invariant C7) —
  [`static/refs/human-readable/frame-vocabulary.md`](../../static/refs/human-readable/frame-vocabulary.md).
- Referential-integrity phased plan (STRICT/ADVISORY policy, `ER:REF` source) —
  [`docs/architecture/referential-integrity-architecture.md`](../architecture/referential-integrity-architecture.md).
- EPCL — *Epistemic Problem Classification Language* —
  [`static/refs/human-readable/EPCL.md`](../../static/refs/human-readable/EPCL.md) (the controlled-vocabulary
  precedent: one term, one meaning; stable codes over prose).
- PALS's Law — `CLAUDE.md`, *LLM Output Verification* (untrusted producer at the
  write boundary).

---

## 7. Appendix A — Normative implementation contracts

This appendix is **normative**: it is the contract an implementer codes against.
Phase numbers in §4 refer here. All file paths are operator-owned source (no
generator step).

### A.1 Types (`src/generated/errors.ts`)

```ts
// Discriminated by `action`; each variant carries exactly the fields its
// remediation needs. This is the machine contract the agent branches on.
export type Remediation =
  | { action: "correct_field" }                                              // ER:VAL
  | { action: "create_referent"; resource: string; businessKey: string; then: "retry" } // ER:REF
  | { action: "create_or_fix_id" }                                           // ER:NFD
  | { action: "reread_retry" }                                               // ER:VER, ER:PRE
  | { action: "use_existing"; id: string }                                   // ER:DUP
  | { action: "new_idempotency_key" }                                        // ER:IDM
  | { action: "legal_transition"; allowed: string[] }                        // ER:STATE
  | { action: "wait_retry"; retryAfter: number }                             // ER:RATE
  | { action: "reauthenticate" }                                             // ER:AUTH
  | { action: "escalate" }                                                   // ER:FBD, ER:INT
  | { action: "backoff_retry" }                                              // ER:EXT
  | { action: "abandon" };                                                   // ER:NIMP

export interface Violation {
  path: string;                       // RFC 6901 JSON Pointer into the request body
  value?: unknown;                    // the offending value
  rule: string;                       // constraint/law name, e.g. "reference-exists"
  expected?: string;                  // allowed set / format / target resource
  policy?: "STRICT" | "ADVISORY";     // references only
}

// Optional structured payload supplied at throw time (by the factories).
export interface ErrorExtra {
  violations?: Violation[];
  remediation?: Remediation;
  law?: string | null;
  retryAfter?: number;
}

// The serialized problem+json body (RFC 9457 base + FRAME extensions).
export interface ErrorEnvelope {
  type: string; title: string; status: number; detail?: string; instance?: string;
  code: ErrorCode; retryable: boolean; retryAfter?: number;
  law?: string | null;
  violations?: Violation[];
  remediation?: Remediation;
}

interface ErrorRegistryRow {
  code: `ER:${string}`;               // ER:* stable machine class (literal narrowed by `as const`)
  status: number;                     // HTTP status
  retryable: boolean;                 // same request may later succeed unchanged
  remediation: Remediation["action"]; // default action for the class
  law: string | null;                 // default law; per-instance `extra.law` overrides
}
// NB: ErrorRegistryRow.code is `ER:${string}` (NOT ErrorCode) to avoid a circular
// type — ErrorCode (A.2) is derived from the `as const` registry, which in turn
// `satisfies Record<string, ErrorRegistryRow>`.
```

### A.2 The registry — single source of truth (`src/generated/errors.ts`)

```ts
export const ERROR_REGISTRY = {
  validation_failed:        { code: "ER:VAL",   status: 422, retryable: false, remediation: "correct_field",      law: null },
  reference_not_found:      { code: "ER:REF",   status: 422, retryable: false, remediation: "create_referent",    law: "reference-policy:STRICT" },
  not_found:                { code: "ER:NFD",   status: 404, retryable: false, remediation: "create_or_fix_id",   law: null },
  version_conflict:         { code: "ER:VER",   status: 409, retryable: true,  remediation: "reread_retry",       law: null },
  duplicate_resource:       { code: "ER:DUP",   status: 409, retryable: false, remediation: "use_existing",       law: null },
  idempotency_conflict:     { code: "ER:IDM",   status: 409, retryable: false, remediation: "new_idempotency_key", law: null },
  precondition_failed:      { code: "ER:PRE",   status: 412, retryable: false, remediation: "reread_retry",       law: null },
  invalid_state_transition: { code: "ER:STATE", status: 409, retryable: false, remediation: "legal_transition",   law: null },
  rate_limited:             { code: "ER:RATE",  status: 429, retryable: true,  remediation: "wait_retry",         law: null },
  unauthorized:             { code: "ER:AUTH",  status: 401, retryable: false, remediation: "reauthenticate",     law: null },
  forbidden:                { code: "ER:FBD",   status: 403, retryable: false, remediation: "escalate",           law: null },
  external_service_failed:  { code: "ER:EXT",   status: 502, retryable: true,  remediation: "backoff_retry",      law: null },
  not_implemented:          { code: "ER:NIMP",  status: 501, retryable: false, remediation: "abandon",            law: null },
  internal_error:           { code: "ER:INT",   status: 500, retryable: false, remediation: "escalate",           law: null },
} as const satisfies Record<string, ErrorRegistryRow>;

export type ErrorClass = keyof typeof ERROR_REGISTRY;                  // replaces the hand-typed union
export type ErrorCode  = (typeof ERROR_REGISTRY)[ErrorClass]["code"];

// Back-compat projection (keep the export name; existing importers unaffected):
export const ERROR_TAXONOMY: Record<ErrorClass, { status: number; retryable: boolean }> =
  Object.fromEntries(Object.entries(ERROR_REGISTRY)
    .map(([k, r]) => [k, { status: r.status, retryable: r.retryable }])) as any;
```

> The 14 rows reproduce the §2.2 table verbatim. The drift test (A.5) parses §2.2
> / vocabulary §12 and asserts equality, so this literal and the doc cannot
> diverge.

### A.3 `DomainError` — backward-compatible constructor (`src/generated/errors.ts`)

```ts
export class DomainError extends Error {
  constructor(
    public errorClass: ErrorClass,
    message?: string,                 // 2nd arg stays a string → existing call sites unchanged
    public extra: ErrorExtra = {},    // new optional structured payload (factories fill it)
  ) { super(message ?? errorClass); }

  private get row() { return ERROR_REGISTRY[this.errorClass]; }
  get status(): number   { return this.row.status; }
  get retryable(): boolean { return this.row.retryable; }
  get code(): ErrorCode  { return this.row.code; }
  get law(): string | null { return this.extra.law ?? this.row.law; }
}
```

*Migration:* the ~40 existing `new DomainError(class, "msg")` sites compile
unchanged. Sites that should emit structured violations/remediation switch to the
`Errors` factory (A.4); un-migrated sites serialize with the registry-default
`code`/`retryable` and no `violations` (degraded, valid).

### A.4 Factories (`src/application/errors/factories.ts`, new, operator-owned)

One constructor per structured class; the rest fall back to the registry default.
Example (`referenceNotFound` in §2.4). Factories are the only place envelopes are
assembled, so per-site drift is impossible (DIP/LSP guard).

### A.5 Serializer (`src/generated/problem.ts`)

`handleError` builds the envelope from the registry + `extra`; `instance` is the
Fastify request id (`req.id`). Field omission rule: omit `undefined`; never emit
`null` except `law` (which is explicitly nullable).

```ts
export function handleError(req, reply, err) {
  if (err instanceof DomainError) {
    const r = ERROR_REGISTRY[err.errorClass];
    const body: ErrorEnvelope = {
      type: `https://errors.example/${err.errorClass}`, title: err.errorClass,
      status: r.status, detail: err.message, instance: req.id,
      code: r.code, retryable: r.retryable, law: err.law,
      ...(err.extra.violations ? { violations: err.extra.violations } : {}),
      ...(err.extra.remediation ? { remediation: err.extra.remediation } : {}),
      ...(err.extra.retryAfter != null ? { retryAfter: err.extra.retryAfter } : {}),
    };
    return reply.code(r.status).header("Content-Type", "application/problem+json").send(body);
  }
  // Carve-out (decided): framework/transport 4xx keep title-only, NO `code`.
  // … existing FST_ERR_* branch unchanged …
}
```

### A.6 Files touched (per phase)

| Phase | Files | Net change |
|---|---|---|
| 1 | `src/generated/errors.ts`, `src/generated/problem.ts`, `src/generated/buildApp.ts` (404 path), `src/application/errors/factories.ts` (new), `src/application/crud/factory.ts` + command handlers (Zod→`violations[]`) | registry + envelope + factories + validation decomposition |
| 2 | `src/application/crud/factory.ts`, `src/generated/handlers/commands/*`, reference-gate helper (per companion doc) | `ER:REF` at the domain layer |
| 3 | `src/application/errors/factories.ts`, throw sites for `ER:VER`/`ER:DUP`/`ER:STATE`/`ER:RATE` | discriminated remediations |
| 4 | `src/application/crud/register.ts`, `src/generated/openapi.ts`, new drift-test files | OpenAPI projector + drift tests |

### A.7 Acceptance tests (the C7 "operates consistency" gates)

1. **Serialization** — for each registry class, a thrown `DomainError` serializes
   with the right `code`, `status`, `retryable`, and (where set) `remediation`.
2. **`violations[]`** — a Zod-invalid CRUD body yields ≥1 `violation` with a JSON
   Pointer `path`; a domain-law failure yields one `violation` per rule.
3. **`ER:REF`** — a write with a dangling STRICT reference returns the A-canonical
   `ER:REF` envelope (domain-layer, so pg-mem covers it); an ADVISORY miss → 201 +
   dangling-advisory signal.
4. **404 carve-in** — the catch-all 404 carries `code: "ER:NFD"`.
5. **Carve-out** — a malformed-body request returns 400 with `title` and **no
   `code`** (the only path that omits `code`).
6. **Drift (compile-time)** — `ErrorClass` is assignable to/from `keyof typeof
   ERROR_REGISTRY`.
7. **Drift (runtime)** — the set `{row.code}` equals the `ER:*` codes parsed from
   `static/refs/human-readable/frame-vocabulary.md` §12; the OpenAPI error responses equal the
   registry projection; every `new DomainError(...)`/factory call in `src/` uses a
   registry class.
