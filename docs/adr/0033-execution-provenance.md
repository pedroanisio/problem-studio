---
title: "ADR-0033: Execution Provenance — Linking Evidence to the Run That Produced It (v9.10.0)"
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

# ADR-0033: Execution Provenance — Linking Evidence to the Run That Produced It (v9.10.0)

| | |
|---|---|
| **Status** | Accepted — additive, report-only |
| **Date** | 2026-08-15 |
| **Scope** | `evidence.trialId`; `trials.canaries`; `src/domain/execution-provenance.ts`; two sweep lints |
| **Source** | FRAME-VISION §Preserve Everything That Matters, §Verifiers are claims too |
| **Builds on** | [ADR-0011](./0011-evidence-discipline.md) (evidence strength + lifecycle), [ADR-0009](./0009-enumeration-sweep.md) (the sweep's report-only lints) |

## 1. Two commitments the implementation did not keep

FRAME-VISION is not aspirational about this. It states the objective directly:

> *"The objective is to preserve not merely the conclusion, but the **path that produced the conclusion**."*

and enumerates what must be kept — *"every source; every piece of code; every
log; **every execution**; every certificate a checker emits; every canary battery
a verifier passed."*

The schema nearly delivered it. `trial_artifacts` binds an execution to its
outputs with content, bundle path, manifest root and digest. Claims bind to
evidence. **The join was missing in exactly one place: evidence had no link to
the execution that produced it.**

The consequence is not subtle. Thirteen `E:CMP` rows behind one trial, and
thirteen assertions typed by hand, are **the same shape in the database**. No
query separates them. That is not a gate failing — there was no gate, and nothing
to build one from.

The second commitment is §Verifiers are claims too:

> *"two independent methods where feasible … **canaries in both directions** —
> accept known-good inputs, reject known-bad ones … a verifier without a canary
> battery is itself an `open` claim, and everything it 'proves' inherits that."*

`trials` recorded `execution`, `outcome`, `failureMode`, `insights`, `residue`,
`provenance`, `parameters` — and no battery. So `checked` evidence was admitted
on the strength of its **type label**: the grade asserts a *kind* of work, never
an *instance* of validated work. A session that ran three canaries and passed
them got no more credit than a bare assertion.

### What prompted this

A controlled two-arm experiment produced, on the same server build and the same
gates: 5 claims / 5 evidence / 6 trials in one arm, and 7 claims / **13
evidence** / **1 trial** in the other. Nothing in the system could say whether
that was one run legitimately yielding many observations or evidence asserted
without work behind it. Both readings are consistent with every row.

## 2. Decision

### 2.1 `evidence.trialId` — nullable, STRICT, problem-scoped, `SET NULL`

Four properties, each load-bearing:

- **Nullable.** A hand derivation, an import, a pinned citation legitimately has
  no execution. FRAME-VISION admits `witnessed` and `cited` evidence, neither of
  which runs anything. This is a **link, never a requirement.**
- **STRICT reference.** Naming a trial that does not exist is *worse* than naming
  none: it reads as provenance while pointing at nothing.
- **Problem-scoped.** Evidence for problem P may not cite an execution from
  problem Q — otherwise the link asserts a provenance that points somewhere else
  entirely.
- **`ON DELETE SET NULL`, not `CASCADE`.** Evidence is the record that something
  was believed on a basis. Deleting the basis must not erase the belief; it must
  leave a row whose provenance is now empty, which the sweep reports as unlinked.
  Cascading would silently delete a claim's support — the failure mode ADR-0011
  already rejected for voided evidence: *"a bad harness does not make true
  mathematics false; it makes it unsupported."*

### 2.2 `trials.canaries` — typed, not free-form jsonb

`[{ name, direction: "accept" | "reject", passed }]`, validated by Zod at
admission. Typed deliberately: an untyped field would accept anything and the
lint would be reading noise.

`canaryBatteryStatus` returns one of four values, and two of the orderings are
decisions rather than mechanics:

| Status | Meaning |
|---|---|
| `complete` | both directions present, all passing |
| `absent` | no battery at all |
| `incomplete` | one-directional — accepting known-good proves only half |
| `failing` | any canary got a known answer wrong |

- **`failing` outranks `incomplete`.** When a battery is both one-way and wrong,
  the wrong answer is the louder fact; a reader needs to know the verifier is
  broken before being told the battery is thin.
- **Repetition does not help.** Five accept-canaries are still one direction —
  FRAME-VISION §Evidence has strength: *"strength never increases by repetition,
  restatement, or consensus."* The same holds of a battery.

### 2.3 Both are LINTS. Neither gates.

This is the central decision and it is deliberate.

The vision's own discipline draws the line: *"the discipline distinguishes what
it can make unrepresentable from what it can only make reviewable."* Two reasons
these fall on the reviewable side:

1. **A gate would refuse legitimate work.** Back-dated evidence, imports, hand
   derivations and pinned citations have no execution by their nature.
2. **The inheritance rule needs the data first.** Implementing *"everything it
   proves inherits that"* means a battery-less verifier demotes its claims to
   `open`. Shipping that today would make **every trial ever recorded**
   retroactively unsupported — a migration disguised as a principle.

So the sweep reports and nothing moves:

```jsonc
"unlinkedExecutionEvidence": ["ev-1", "ev-7"],
"canaryBatteries": { "absent": ["t-3"], "incomplete": ["t-9"], "failing": [] }
```

Record now, measure against real problems, and decide the gate once the field is
populated. The reconciliation machinery from ADR-0027 is the natural vehicle when
that day comes: it already reports without acting, and enforcement already sits
behind an operator switch.

### 2.4 `EXECUTION_BACKED_EVIDENCE` is narrow on purpose

Only `E:CMP` (computation) and `E:ENM` (enumeration) — unambiguously machine
runs. `E:PRF` may be a derivation checked line by line, `E:WIT` a witness
exhibited by hand, `E:REF`/`E:RCL` citations, `E:AUT` authority.

A wider set would report legitimate evidence as unlinked and train its reader to
ignore the lint, which is the failure mode of every lint that cries wolf.

## 3. Alternatives rejected

| Alternative | Why not |
|---|---|
| Require `trialId` on all evidence | Refuses citations, imports and hand derivations — evidence kinds the vision explicitly admits |
| `ON DELETE CASCADE` | Deleting an execution would silently delete the claim's support |
| Implement the inheritance rule now | Retroactively unsupports every existing trial; a migration wearing a principle's clothes |
| Free-form `canaries` jsonb | The lint would be reading unvalidated noise |
| Treat `E:PRF`/`E:WIT` as execution-backed | Hand derivations legitimately have no run; the lint would cry wolf |
| Infer the trial from timestamps | An invented link is worse than an absent one — the defect this ADR exists to remove |
| A new FRAME law in `LAW_REGISTRY` | A law needs a gate (ADR-0028's parity guard enforces this). These are lints; the existing `falsifierLint` / `uncertifiedNegatives` pair is the right precedent |

## 4. Consequences

**Additive and inert.** Two nullable columns, one FK, two report-only lint
fields on the sweep response. No existing row is touched, no write path changes
behaviour, and nothing is demoted. A deployment that never populates either field
behaves exactly as before — except that the sweep now tells it so.

**What this does NOT do.** It does not establish that evidence corresponds to
work done. It makes the question *askable*: before this, "which run produced this
evidence?" had no answer in the schema; now it has one, and its absence is
reported rather than invisible. Whether a populated link is *honest* is not
decidable from the ledger and is not claimed.

**Migration guidance.** `drizzle/0053_melted_firebrand.sql` is additive. Existing
evidence has `trial_id = NULL` and will appear in `unlinkedExecutionEvidence` when
its type is `E:CMP`/`E:ENM` — that is correct and expected: the link genuinely is
unknown for rows written before it existed. Existing trials appear under
`canaryBatteries.absent` for the same reason. **Neither is a defect to fix
retroactively;** backfilling either with a guess would fabricate exactly the
provenance this ADR exists to make honest.

## 5. Verification

| Suite | Asserts |
|---|---|
| `test/unit/execution-provenance.test.ts` (20) | which types are execution-backed and which are not; unlinked detection incl. voided exclusion, null types, sorting, purity; all four battery statuses incl. `failing` outranking `incomplete` and repetition not counting; malformed jsonb cannot throw |
| `test/routes/execution-provenance.test.ts` (17) | `trialId` accepted, optional, STRICT-refused when dangling, refused across problems; both lints appear on the sweep and stay quiet on linked/hand-proof evidence; canaries accepted, optional, refused on bad direction or missing outcome; **both lints REPORT ONLY — no demotion, no voiding** |
| `test/integration/execution-provenance.postgres.test.ts` (4) | **real Postgres**: deleting a trial empties the link and keeps the evidence; the FK refuses a dangling id; null accepted; the battery round-trips through jsonb unchanged |
