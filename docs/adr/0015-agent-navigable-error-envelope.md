---
title: "ADR-0015: Agent-Navigable Error Envelope (law, rule ids, allowed targets, honest classification)"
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

# ADR-0015: Agent-Navigable Error Envelope

| | |
|---|---|
| **Status** | Accepted |
| **Date** | 2026-08-14 |
| **Related** | [ADR-0001](0001-agent-actionable-error-envelope.md) (the envelope this refines), [ADR-0003](0003-claim-transition-matrix.md) (whose 422 this preserves), [ADR-0006](0006-api-evolution-policy.md) (evolution policy), [ADR-0011](0011-evidence-discipline.md), [`FRAME-VISION.md`](../../FRAME-VISION.md) |
| **Scope** | The error envelope's machine fields. No new error classes, no status changes to any documented class. |

## 1. Context

An audit of all 14 error classes and all 156 throw sites asked one question:
*can an AI agent navigate this API from its errors alone?*

The envelope infrastructure was already good — RFC 9457 plus `code`,
`retryable`, `remediation`, `violations[]`, `law`, and a dereferenceable
`type`. The **content** was not. Three findings drove this ADR:

1. **The machine fields were empty while the prose was rich.** `law` was
   populated at exactly one site in the codebase
   (`reference-policy:STRICT`); every FRAME gate left it `null` and named its
   law in English inside `detail` — the one field
   [frame-vocabulary §12](../../static/refs/human-readable/frame-vocabulary.md)
   forbids an agent from parsing for control flow. `violations[].rule` had the
   same problem: every domain gate fell through to the placeholder
   `"domain-rule"`, so a vacuous falsifier, a circular justification and a
   forbidden demotion were indistinguishable to a consumer.

2. **Some instructions were wrong, not merely thin.** A cycle rejection told
   the agent to `correct_field` on `/claimRelationships` — but a cycle has no
   offending *value*; the edge cannot exist at all. An unconfigured triple
   store returned `abandon`, telling an agent to stop pursuing a capability
   that setting `FUSEKI_URL` enables. `legal_transition.allowed[]` — the only
   machine-readable "what may I do next" in the whole envelope — shipped prose
   (`"issue a new key"`) at three of seven sites, breaking
   `allowed.includes(target)` for every consumer.

3. **Upstream failures were reported as our faults.** Bare `throw new Error`
   in `src/infrastructure/**` fell through to the terminal `internal_error`
   branch: a Fuseki hiccup arrived as `ER:INT`/500/`escalate`/not-retryable.
   The agent was told to page a human over a retryable dependency blip. The
   same messages interpolated the upstream response **body**, which then became
   our envelope's `detail`.

## 2. Decisions

### 2.1 `law` is populated, with a closed published vocabulary

Every FRAME gate names its governing invariant. The vocabulary is the table in
frame-vocabulary §12: the enforced-invariant ids (`C2`, `C5`), the ADR rule ids
(`ADR-0003:claim-transition-matrix`, `ADR-0011:falsifier-admission`, …), the
VISION rules (`VISION:contradiction`, `VISION:methodic-doubt`), and
`reference-policy:STRICT`. `law` stays `null` only where no named invariant
governs the rejection.

### 2.2 `violations[].rule` is a stable identifier, enforced by the type checker

`validationErrorFromRules` now **requires** a `rule`. The placeholder default
`"domain-rule"` is gone. This is deliberately a compile-time constraint rather
than a lint: a new gate cannot be added without naming the rule it enforces,
because the code will not build.

### 2.3 `violations[].allowed[]` carries closed target sets

Where a rule defines a closed set of legal targets, the envelope carries them
as data. An **empty array means terminal** — no target is reachable. This is
what makes the claim transition matrix navigable without a second call.

### 2.4 The claim transition refusal keeps its 422

[ADR-0003 §4](0003-claim-transition-matrix.md) records this refusal as
422/`ER:VAL`, and consumers may be pinned to it. Moving it to
409/`ER:STATE` — which the `legal_transition` remediation was designed for —
would contradict an accepted ADR and break those consumers for a cosmetic gain.
**The class is unchanged.** The legal targets ride in `violations[].allowed`
inside the existing contract instead.

This is the general rule adopted here: *fill the envelope, do not renumber it.*

### 2.5 Remediation tells the truth about what the agent should do

- A rule no field correction can satisfy (`claim-dag-acyclic`,
  `justification-acyclic`, `evidence-void-terminal`, `self-merge`,
  `conflict-already-resolved`) returns `abandon`.
- A **config-gated** capability returns `escalate` (an operator enables it),
  not `abandon` (it will never work). `Errors.notImplemented` takes an optional
  remediation; the default remains `abandon`.
- `allowed[]` contains state tokens only. Prose moved to `detail`.

### 2.6 Upstream failures are `ER:EXT`; caller input is `ER:VAL`

Two HTTP-agnostic markers are raised by `src/infrastructure/**` and mapped once
in `handleError`:

| thrown | mapped to | why |
|---|---|---|
| `ExternalServiceError` | `ER:EXT` · 502 · retryable · `backoff_retry` | an upstream dependency failed (or its circuit is open) |
| `ExternalInputRejectedError` | `ER:VAL` · 422 · `correct_field` | the caller's input broke the service's contract before we called it |

Infrastructure does **not** construct `DomainError`: ADR-0001 keeps that behind
the typed factories (pinned by `test/adr-error-factory-drift.test.ts`), and
these markers preserve that boundary.

### 2.7 `detail` is prose; the payload lives in `violations`

`ZodError.message` is the pretty-printed JSON of the issue array. Using it as
`detail` shipped the machine payload twice on the API's most frequent error
class. `detail` is now a one-line summary naming the failing paths.

An upstream response **body** never appears in `detail`. It is retained on
`ExternalServiceError.upstreamBody` for server-side logging, so debuggability is
preserved without forwarding another system's payload to our client.

## 3. Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Move transition refusals to 409 `ER:STATE` | Contradicts accepted ADR-0003 §4 and breaks pinned consumers. §2.4. |
| Add epistemic remediation actions (`add_evidence`, `dispose_claim`, `raise_strength`, …) | The right long-term shape, but `Remediation` is a published union: new members are additive for producers and breaking for exhaustive consumers, so it needs its own ADR and an ADR-0006 cutover. Deliberately **not** in this batch; everything here is useful without it. |
| Flip `ER:VER`'s `retryable` to `false` | frame-vocabulary defines `retryable` as "may the *same* request succeed later unchanged", under which `ER:VER` (which requires a re-read first) is arguably mis-flagged. ADR-0001 documents it as `yes` and agents act on it. Changing it is a contract change; recorded as a residual instead of silently flipped. See §5. |
| Lint for `"domain-rule"` instead of requiring `rule` | A lint is a guard you can ignore; a required parameter is one you cannot. §2.2. |

## 4. Consequences

- Additive minor. No error class changed status; no envelope field was removed.
  `violations[].allowed` is new and is declared in the published
  `ProblemDetails` schema — which uses `additionalProperties: false` on
  violation items, so shipping the field without the schema update would have
  failed closed on every spec-validating consumer (the same failure mode as the
  3.1.0 sparse-serialization defect).
- `remediation.action` now publishes an `enum` in the OpenAPI schema, derived
  from `ERROR_REGISTRY` so the published vocabulary cannot drift from what the
  server can emit.
- Consumers that matched the exact `detail` string of a Zod failure, of an
  infrastructure failure, or of the two reclassified 404s must re-pin. Consumers
  following the documented contract (branch on `code`, act on
  `remediation.action`, retry iff `retryable`) are unaffected.
- The doc-drift guard now checks documented HTTP status codes against
  `ERROR_REGISTRY`. This closed a live drift: `.env.example` and
  `docs/product/product-features-and-tiering.md` both promised 503 for an unconfigured
  triple store while the code returned 501.

## 5. Residual (recorded, not fixed)

`ER:VER` is `retryable: true` while its remediation is `reread_retry`, which
requires the request to change. Under frame-vocabulary's definition of
`retryable` these disagree. Both are documented in ADR-0001 and acted upon by
consumers, so this ADR pins the current (status, retryable, remediation) triple
of all 14 classes in `test/errors.remediation-integrity.test.ts` rather than
changing it. Resolving the ambiguity is a contract change for a superseding ADR.

## 6. Verification

- `test/errors.external-classification.test.ts` — classification + body-leak.
- `test/errors.detail-hygiene.test.ts` — `detail` carries no serialized payload.
- `test/errors.remediation-integrity.test.ts` — `allowed[]` purity (including a
  static scan of every call site), remediation override, registry pinning.
- `test/routes/frame-law-envelope.test.ts` — `law`, `rule` and `allowed` at the
  route boundary for the transition matrix, C5, and state legality.
- `test/routes/shacl.test.ts` — config-gated capability returns `escalate`.
- `test/architecture/doc-status-code-drift.test.ts` — the documented-status guard.
