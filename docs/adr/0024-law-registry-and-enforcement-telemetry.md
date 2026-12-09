---
title: "ADR-0024: The Law Registry and Enforcement Telemetry (v9.2.0)"
status: accepted
date: "2026-08-15"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# ADR-0024: The Law Registry and Enforcement Telemetry (v9.2.0)

| | |
|---|---|
| **Status** | Accepted — additive |
| **Date** | 2026-08-15 |
| **Scope** | `src/domain/laws.ts`; `GET /frame/laws`; two Prometheus series; `ErrorExtra.law` narrowed to `LawId` |
| **Plan** | [ledger-integrity-plan.md](../history/ledger-integrity-plan.md) steps A1–A2 |
| **Builds on** | [ADR-0016](./0016-epistemic-remediation-vocabulary.md) (the refusal envelope), [ADR-0021](./0021-gate-serialization-and-mandatory-session.md) (the gate serialization these counters observe) |

## 1. Two gaps, one root

**A1 — the rules this system enforces were not enumerable.** Fifteen laws
existed as thirteen gate functions and fifteen `law:` string literals scattered
through the write path. An agent that received `law: "VISION:methodic-doubt"` in
a 422 had nowhere to resolve it. No operator could answer "what does this system
actually enforce?" without reading the source. And nothing stopped a gate
emitting a `law` value that appeared in no documentation at all — the envelope
would look authoritative and resolve to nothing.

**A2 — the system could not show its own enforcement.** `observability.ts`
counted `http_requests_total` by (tenant, method, route, status). A 422 told you
that *something* was refused; it never told you *which law fired*. "How often
does the premise gate stop someone, and whom?" was unanswerable against the code
as it stood — which meant a gate could rot into a no-op and nothing would say so.

The root is the same in both: **enforcement was expressed as behaviour, never as
data.** A rule you cannot enumerate is a rule you cannot check, serve, count, or
prove. Everything downstream in [the ledger-integrity plan](../history/ledger-integrity-plan.md)
— detectors (A4), reconciliation (A5), database backstops (A9), the gate↔detector
parity guard (A7) — needs a list to iterate. This ADR builds the list.

## 2. Decision

### 2.1 `LAW_REGISTRY` — one source, six consumers

`src/domain/laws.ts` declares every enforced law as data:

```ts
export const LAW_REGISTRY = {
  "VISION:methodic-doubt": {
    title: "Use forces disposition — an unreviewed claim may not serve as a premise, …",
    source: "FRAME-VISION §Review Must Be Bounded to Be Real; ADR-0013, ADR-0021",
    rules: ["use-forces-disposition", "session-required"],
    enforcedBy: "enforceDispositionGate",
    detector: null,       // ← A4 fills this
    backstop: false,      // ← A9 flips this
    metric: "methodic_doubt",
  },
  // … 15 total
} as const satisfies Record<string, Law>;
export type LawId = keyof typeof LAW_REGISTRY;
```

| Consumer | Uses |
|---|---|
| enforcement | `ErrorExtra.law` is typed `LawId \| null` — a typo in a gate is a **build error** |
| detection | `detector` names the conformance check (A4) |
| telemetry | `metric` is the Prometheus label value (A2, below) |
| audit | the law that caused a system-derived mutation (A3) |
| docs | served at `GET /frame/laws` |
| parity | the guard that fails the build on a gate with no detector (A7) |

This is the codebase's own idiom, not an invention: `TOOL_REGISTRY` is documented
as "data, not code. One source drives three consumers", and `ERROR_REGISTRY`
drives the taxonomy, the OpenAPI enum and the factories. A law list maintained
*separately* from the gates would drift exactly as the RLS proof once did,
listing three tenant-owned tables it never seeded ([ADR-0023 §5](./0023-advisory-leases-and-session-feed.md)).

**Drift is checked in both directions.** `test/unit/laws.test.ts` scans `src/**`
for `law: "…"` literals and asserts (a) nothing emitted is missing from the
registry, and (b) nothing in the registry is emitted nowhere. The reverse
direction is the one that matters most: a registry entry with no emitter is
advertised surface that does not exist — precisely the defect this project calls
theatre.

### 2.2 `detector: null` and `backstop: false` are the point

Every law ships with `detector: null` and `backstop: false`, and
`GET /frame/laws` publishes the resulting coverage summary
(`{ total: 15, withDetector: 0, withBackstop: 0, undetected: [...] }`).

This is deliberate. **Nothing today detects a violation written around a gate,
and no database constraint holds one.** A registry that implied coverage it does
not have would be the defect the whole plan exists to remove, in a nicer format —
"no divergence found" over a law nothing checks is the same lie as a green test
that asserts nothing. Declaring the gap makes it visible before it is closed, and
gives A4/A9 a place to land where the change is a one-line diff per law.

### 2.3 Telemetry at the error boundary, not at the gate

Two series, both in `observability.ts`'s existing hand-rolled registry:

```
frame_law_refusals_total{law, rule}          # numerator: what was refused, by which rule
frame_gated_writes_total{entity, outcome}    # denominator: what reached the gates at all
```

**The hook lives in `handleError`** ([src/generated/problem.ts:32](../../src/generated/problem.ts#L32)),
the single function every refusal passes through on its way to becoming a
response — *not* at each site where a `DomainError` carrying a `law` is
constructed, which is where [the plan](../history/ledger-integrity-plan.md) originally put it.

Three reasons the boundary is the better place:

1. **It counts what actually reached the client.** An error constructed and then
   swallowed or replaced would over-count at the construction site.
2. **`law`, `rule`, `remediation`, `status` and `req.id` are all in scope there,
   together.** At a gate, the remediation and the final status are not yet decided.
3. **A future gate cannot be un-instrumented without bypassing the error handler
   itself.** Instrumentation you have to remember to add is instrumentation that
   will be forgotten.

### 2.4 The denominator is per-entity, not per-law

`frame_gated_writes_total` is labelled by **entity**, not by law. A write that
passes five gates cannot say which one "would have" fired, so a per-law
denominator would be **invented rather than measured** — and an invented
denominator makes every rate derived from it fiction.

The boundary is drawn precisely, and pinned from both sides by tests:

- A **gate refusal** moves the denominator (`outcome: "refused"`) — the write
  reached enforcement.
- An **OCC refusal** does **not**. A stale `If-Match` is rejected by
  [ADR-0020](./0020-optimistic-concurrency-contract.md)'s precondition *before
  any gate runs*; counting it would inflate the refusal side with conflicts no
  gate ever saw. It is still visible in `frame_law_refusals_total{law="none"}` —
  counted, just not attributed to enforcement.

So the useful query is "of the writes that reached this entity's gates, what
fraction were refused":

```promql
sum by (entity) (rate(frame_gated_writes_total{outcome="refused"}[1h]))
  / sum by (entity) (rate(frame_gated_writes_total[1h]))
```

A gate whose refusal rate is flat zero across a long window is either genuinely
unreachable or **vestigial** — and until A4's detectors exist, this counter is the
only signal that distinguishes "nobody tried" from "the gate stopped working".

### 2.5 Cardinality is bounded to the registry

Label values come from `LAW_REGISTRY[id].metric` (`/^[a-z0-9_]+$/`, unique per
law) and from `violations[0].rule`. Never a claim id, never a tenant id. A
metrics endpoint that grows a series per row is the standard way one becomes an
outage; per-claim detail belongs in the audit log and in findings, which are
queryable. **A counter is not a database.** A test asserts no UUID-shaped value
ever appears in a `frame_law_refusals_total` label.

### 2.6 Telemetry observes the contract; it never shapes it

The whole hook is wrapped in `try { … } catch {}`. The classic observability
own-goal is instrumentation that throws and converts a clean 422 into a 500 — the
refusal the agent needed, destroyed by the code that was supposed to record it.
A test replaces the counter's `inc` with a thrower and asserts the response is
still `422 ER:VAL`.

## 3. Alternatives rejected

| Alternative | Why not |
|---|---|
| A hand-written Markdown table of laws | Drifts silently; that is the failure mode the registry exists to prevent |
| Instrument each gate individually | Every new gate must remember to opt in; A2 would rot the way A1 already had |
| `law` typed as `string` | A typo becomes an envelope that resolves to nothing, discovered by an agent at runtime instead of by `tsc` |
| Per-law denominator | Unmeasurable — a passing write cannot attribute itself to the gate that did not fire |
| Count OCC conflicts as gate refusals | Conflates a concurrency retry with an epistemic refusal; makes the rate useless for both |
| Label counters by tenant | Unbounded cardinality; tenant-level enforcement analytics belong in A6's analytics surface |

## 4. Consequences

**Additive.** `GET /frame/laws` is new and public (a refusal names a law;
resolving that name must not itself require a credential, or the envelope is only
half-actionable). The two counters are new series. `ErrorExtra.law` narrowing
from `string` to `LawId | null` is source-compatible for every existing emitter —
all fifteen were already registry members, which the drift test proves — and is a
**compile-time break for any out-of-tree code constructing a `DomainError` with
an unregistered law**, which is the intended effect.

**What this does NOT do.** It does not enforce anything new. A writer with a
direct database connection can still produce states no gate would allow, and
after this ADR nothing still detects it — `coverage.withDetector` is `0` and says
so. A1/A2 make the laws *legible and countable*; A4–A9 make them *checkable and
held*. Legibility first, because you cannot verify a list you do not have.

## 5. Verification

| Suite | Asserts |
|---|---|
| `test/unit/laws.test.ts` (8) | bidirectional drift scan; every law has title/source/rules; declared rules are actually emitted; metric labels safe and unique |
| `test/routes/frame-laws.test.ts` (6) | public; serves exactly the registry; carries detector/backstop honestly; coverage summary matches |
| `test/routes/enforcement-telemetry.test.ts` (10) | per-law counter; rule split; law isolation; denominator both outcomes; ungated writes excluded; `/metrics` scrape; cardinality bound; structured record shape; broken counter cannot fault a refusal |
| `test/routes/enforcement-telemetry-integration.test.ts` (9) | lawless errors counted, not crashed; non-`DomainError` untouched; entity labelling; OCC-vs-gate denominator boundary from both sides; successful writes emit no refusal record; emitted law always resolves |
