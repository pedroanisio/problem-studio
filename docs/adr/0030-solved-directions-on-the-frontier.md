---
title: "ADR-0030: Solved Directions on the Frontier (v9.7.0)"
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

# ADR-0030: Solved Directions on the Frontier (v9.7.0)

| | |
|---|---|
| **Status** | Accepted — additive |
| **Date** | 2026-08-15 |
| **Scope** | `FRONTIER_STATUSES`, `trialToFrontierStatus`, `deriveFrontier`, new `deriveDirectionFrontier` in `src/domain/frame-core.ts`; `directions.construction_id`; `GET /problems/{id}/frontier` |
| **Reported by** | An external agent session against a live instance: three constructions, three directions, three trials, every outcome `TO:SOL` — and a frontier reporting all three as `FR:UNT` |
| **Builds on** | [ADR-0008](./0008-grounded-obstruction-triage.md) (grounded triage), RI-4 in [referential-integrity-architecture.md](../architecture/referential-integrity-architecture.md) |

## 1. Three defects with one signature

A reported session recorded three deliverables, solved all three, and read back a
frontier that said **nothing had been tried**. Three separate defects produced it,
and they share a shape: *an unhandled case silently became a confident claim.*

**D1 — `TO:SOL` had no case.** `trialToFrontierStatus` dispatched on `TO:EXC`,
`TO:PAR`, `TO:FAL` and five failure modes, then fell through to `return "FR:UNT"`.
So a solved trial and a direction nobody ever attempted were **the same value** in
the read model. `TO:DEF` fell through too — silently violating TRAIL **RULE TO-5**,
*"TO:DEF preserves the strategy as VIABLE on the frontier"*, which is not a gap in
the spec but a requirement the code contradicted.

**D2 — the trial→construction link was a coincidence.** `trials.discharges` is a
STRICT FK to `directions(directionId)` (RI-4), but `deriveFrontier` keyed its map
by **construction** id and dropped any trial that missed:

```ts
if (!trial.discharges || !frontier.has(trial.discharges)) continue;
```

`constructions` and `directions` are separate tables with no column linking them,
and directions carry their own business-key namespace (`directionId = "D-reduction"`).
So the derivation only worked when an author happened to give a direction its
construction's id. **Where the ids differed — the normal case — every trial outcome
vanished, `TO:EXC` and `FM:SUN` included: dead routes read as untried.** This is the
wider defect; the reported session survived it only by the id coincidence, which
the reporter read as a discipline. It is documented nowhere.

**D3 — `directions.status` is an ungated mirror.** It is an authored column moved
only by the watch-delta path, shadowing a frontier the records already imply. The
UI panel and the stored column can disagree, and in the reported session they did.
`FRAME-VISION.md` forbids exactly this: *"If a lightweight layer must exist, its
entries are **views** of gated claims, derived and disposable — never claims
themselves."*

The reporter's diagnosis of D1 was correct and its wiring analysis was sound. Its
proposed fix — "map `TO:SOL` to a terminal discharged status" — was right in
direction and understated in cost, and it read D2's coincidence as intended design.

## 2. Decision

### 2.1 `FR:SOL` — a seventh frontier status

TRAIL v0.1.0 §10.2 freezes six statuses and has no member for a discharged
direction, because a `TO:SOL` trial ends its analysis with EPCL verdict `V:SOL`
and the frontier stops being the interesting object. FRAME keeps the frontier
readable *after* a solve, so the state needs a name.

The alternative — dropping solved constructions from the frontier set — was
**rejected**. Absence is indistinguishable from "not loaded", which is the same
conflation as `FR:UNT` wearing a different hat, and `PURPOSE.md` is explicit:
*gaps are surfaced, not hidden*. A resuming agent must be able to see that a
direction was solved, not infer it from a missing row.

`FR:SOL` is declared as a **FRAME extension**, never backported into `trail.ttl`.
The alignment generator emits it as such, from the FRAME-side constant, with no
hand-editing of the frozen reference:

```turtle
# FrontierStatus (TRAIL 6) ↔ FrontierStatus (FRAME 7)
trail:FrontierStatus rdfs:subClassOf frame:FrontierStatus .  # FRAME-only: FR:SOL
```

It is appended last in `FRONTIER_STATUSES` and in the `frontier_status` pgEnum so
existing rows keep their ordinals.

### 2.2 `null` means "moves nothing"

`trialToFrontierStatus` now returns `FrontierStatus | null`. `TO:SUP` is governed
by the trial that superseded it and moves nothing of its own; an unrecognised code
moves nothing either. Both used to return `FR:UNT`, laundering "I have no case for
this" into the confident assertion "never attempted". **Every member of
`TRIAL_OUTCOMES` now has an explicit case**, so a seventh outcome forces a decision
instead of inheriting a default.

A no-movement trial still joins `basis`: the path is preserved even where it
changed no conclusion.

### 2.3 `FR:SOL` is absorbing and dominates `FR:DED`

`TO:SOL` requires EPCL `V:SOL` on every targeted clause (RULE TO-1); `TO:EXC` only
claims the strategy inapplicable. A constructed, verified solution is the
counterexample to its own exclusion, so `FR:SOL` wins — and the derivation is
order-independent, so it wins regardless of which trial was recorded first.

Both trial ids stay in `basis`. The contradiction is **reported, not resolved**:
*"a contradiction held silently is a bug in the method."* This ADR deliberately
does **not** raise a `conflicts_with` event for it — that is a claim-layer
mechanism, and inventing a frontier-layer analogue here would be scope the
evidence does not yet demand. The basis makes it inspectable, which is the floor.

### 2.4 `directions.construction_id` — the missing edge

A nullable, `ON DELETE SET NULL` FK to `constructions`, STRICT and problem-scoped
at the application layer. `deriveFrontier` resolves `trial.discharges` → direction
→ construction, **falling back to the direct id match** so pre-existing instances
(the H(668) fixture among them) keep working unchanged. RI-4's stated goal — *"the
trial→avenue→frontier chain becomes a real, enforced edge"* — is only now actually
true; RI-4 enforced the trial→direction half and left direction→construction
unmodelled.

### 2.5 The direction frontier is derived, and drift is named

`deriveDirectionFrontier` computes each direction's status from the trials that
discharged it, most-decisive-wins. `GET /problems/{id}/frontier` returns it beside
the construction frontier, and each entry carries:

- `status` — derived, authoritative;
- `storedStatus` — the authored `directions.status` column, echoed;
- `drift` — true where they disagree.

This is the treatment FRAME already gives an agent's hand-written frontier: *when
they match, that is evidence the record is sound; when they diverge, the divergence
is the finding.* A direction no trial has touched keeps its authored status — a
plan-time guess is the only information available, and overwriting it with `FR:UNT`
would claim knowledge the ledger does not have. The **first** real outcome displaces
that guess however decisive the guess claimed to be; after that, decisiveness decides.

The authored column is **not** removed. Removing it is a write-surface break for
every client that authors a plan, and the watch-delta path legitimately moves it.
Reporting the drift converts an invisible disagreement into a visible one, which is
what "No Ungated Layers" actually requires of a view.

### 2.6 The response enum is derived, not transcribed

The OpenAPI `status` enum was a hand-copied six-value list. It now spreads
`FRONTIER_STATUSES`. A transcribed value set is precisely how `FR:SOL` could have
shipped in the domain and not in the contract — the same class of drift the
reporter's own parity test fell into (see §5).

## 3. Consequences

- **Positive.** A solved direction reads as solved. A dead direction stops reading
  as untried whenever its ids differ. `TO:DEF` obeys RULE TO-5. Unhandled outcomes
  are visibly unhandled instead of defaulting to a lie. The stored/derived
  disagreement is reported on every read.
- **Negative — enum widening.** `FR:SOL` is a new value every consumer of
  `frontier_status` must tolerate. Consumers that exhaustively switch on the six
  old values need a case; TypeScript consumers get a compile error, untyped ones
  do not. Called out in the migration notes below.
- **Negative — response shape.** `GET /problems/{id}/frontier` gains a required
  `directionFrontier` key. Additive for readers that ignore unknown keys; a
  contract change for those that do not.
- **Negative — a second authority on direction status.** `directions.status` and
  the derived value now both exist and can disagree by design. Mitigated by making
  the disagreement explicit (`drift`) rather than silent, but the honest statement
  is that this is a reported inconsistency, not an eliminated one. Eliminating it
  means removing the authored column, which is a breaking change deferred to the
  operator's call.
- **Compliance.** `npm run check:frame-trail-align` proves the extension is declared
  against the frozen TRAIL set rather than smuggled into it. The alignment,
  ontology, doc-drift, and db-generate gates all pass.

## 4. Migration

`drizzle/0052_late_logan.sql`:

```sql
ALTER TYPE "public"."frontier_status" ADD VALUE 'FR:SOL';
ALTER TABLE "directions" ADD COLUMN "construction_id" text;
ALTER TABLE "directions" ADD CONSTRAINT "directions_construction_id_constructions_id_fk"
  FOREIGN KEY ("construction_id") REFERENCES "public"."constructions"("id") ON DELETE set null;
```

The new enum value is added but not *used* in the same transaction, which is what
PostgreSQL requires of `ALTER TYPE ... ADD VALUE` inside a transaction block (PG 12+).

**No backfill runs, and none is implied.** `construction_id` is left NULL on every
existing row. Existing instances keep working through the direct-id fallback, and a
NULL is the truthful record of "nobody has stated which construction this direction
attacks" — inferring it from an id coincidence would be exactly the asserted-as-derived
defect this repository exists to prevent. Operators who want the edge explicit should
`PATCH /directions/{id}` with the `constructionId`, which is the same act as any other
authored fact and is auditable as such.

Existing `directions.status` values are untouched. On the next frontier read they may
report `drift: true` — that is the pre-existing disagreement becoming visible, not a
change this migration introduced.

## 5. A note on the parity test that defended the bug

The reporting agent held a test pinning `expectedFrontierStatus("TO:SOL") === "FR:UNT"`,
described as transcribed from this repository so that drift would fail there rather
than in a live session. This repository's `frame-core.test.ts` **never asserted
`TO:SOL`** — it asserted `TO:PAR`, `TO:EXC` and three failure modes. What was
transcribed was the *fallthrough branch*, pinned as though it were specified behaviour.

A parity test should mirror the assertions its source makes, not the defaults its
source happens to have. Pinning an unspecified default converts a gap into a
guarantee and points the drift guard at the wrong thing — which is how a
correctly-built cross-repository check ended up defending the defect it existed to
catch.
