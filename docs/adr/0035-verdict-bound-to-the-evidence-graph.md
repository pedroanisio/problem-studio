---
title: "ADR-0035: The Verdict Is Bound to the Evidence Graph"
status: accepted
date: "2026-12-09"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5.5 (claude-opus-5-5) via Claude Code"
  date: "2026-12-09"
---

# ADR-0035: The Verdict Is Bound to the Evidence Graph

| | |
|---|---|
| **Status** | Accepted. Breaking for any client that reached V:SOL by authoring clause status, filed GT-3 with no trial, or authored a strength above its evidence type |
| **Date** | 2026-12-09 |
| **Scope** | `src/domain/frame-core.ts`, new `src/application/frame/verdict.ts`, `src/application/crud/factory.ts`, `sweep.ts`, `conflicts.ts`, `dedup-review.ts`, `frame-archive.ts`, `src/domain/laws.ts`, migration `0055` |
| **Reported by** | Audit of the RH-artifact ledger (problem `8118a958…`, two sessions, 344 claims) |
| **Builds on** | [ADR-0026](./0026-audit-completeness-and-conformance-derivation.md) (the `FRAME:problem-verdict` law, V:SOL's GT-3 clause), [ADR-0011](./0011-evidence-discipline.md) (strength tiers), [ADR-0033](./0033-execution-provenance.md) (canary batteries) |

## Context

The RH-artifact audit ended at the correct verdict, `V:RUV` with 0 of 3
critical clauses satisfied. Reading the ledger against the code showed that the
gates did not produce that outcome. The operator's discipline did. Three
findings, ranked by how directly they let the stored record say something the
evidence does not:

1. **V:SOL was reachable from authored rows alone.** Clause status is written
   through `POST /clause-status-updates` and was never compared with the claim
   the clause names. A GT-3 record is free text, and its mere existence
   satisfied the gate. The repository's own test reached V:SOL on a problem with
   no claims, evidence or verifications. On the RH ledger, three clause updates
   and one gate record would have stored "solved, confidence 1.00" while the
   root claim "RH holds" had no evidence at all. Separately, the sweep mints a
   GT-3 record for every demotion, so demoting a claim made V:SOL *more*
   reachable.
2. **The confidence band was inverted.** `frameConfidenceLevel` mapped RCL and
   ASR to `high` and DRV to `moderate`. ASR is admitted with no evidence, and
   RCL with no evidence the gate checks (its "source citation" field is
   unenforced). DRV requires derivation evidence. 335 of the 344 RH claims read
   `high`, including "The Riemann Hypothesis holds".
3. **Evidence strength could be authored upward.** The tier was defaulted from
   the evidence type only when absent, so an authored value of any height was
   stored. Two `E:REF` rows on the RH ledger carry `checked`, the tier of a
   machine rerun. Separately, `E:AUT` ("authority without proof", weak in the
   vocabulary) defaulted to `checked`.

FRAME-VISION: "Truth status must be earned by evidence," and a derived value
must not be "an asserted value wearing the costume of a derived one."

## Decision

### §1 — A verdict-critical clause is read through its claim

`bindClausesToClaims` (pure, `frame-core.ts`) is the one definition. A
verdict-critical `CS:SAT` counts only while the claim named by `claimId` is
**established**: `qualityStatus` ∈ {VRF, DRV}, phase `ACT`, not quarantined, and
not refuted or superseded. Otherwise it counts as `CS:UCK`: unchecked, not
violated, because a claim falling back to open says nothing *against* the
clause. The basis string names how many were discounted. CS:VIO, CS:UCK and
non-critical clauses pass through unchanged, since none of them can raise a
verdict.

The authored `clauses.status` is not rewritten. The derivation reads through
it, so a claim that regains its standing restores the clause without anyone
re-authoring it.

**Write gate** (`enforceClauseSatisfaction`, rule `clause-satisfaction-unbacked`,
law `FRAME:problem-verdict`). The gate refuses to store a verdict-critical
CS:SAT that would not be counted. It runs on clause create, clause PATCH (when
`status`, `claimId` or `verdictCritical` changes) and clause-status-update.
Remediation follows the reason:

| Reason | Remediation |
|---|---|
| `unbound`, `claim-missing`, `claim-invalid` | `correct_field` on `/claimId` |
| `claim-quarantined` | `resolve_conflict` naming the claim |
| `claim-not-established` | `add_evidence` naming the claim and the VRF-grade types |

**Recompute on claim movement.** A verdict now depends on claims, so
`recomputeVerdictsForClaims` runs wherever a claim's epistemic state moves:
authored PATCH and DELETE, `raiseConflict`, conflict resolution, and dedup
supersession. It writes nothing unless some clause names the claim and the
derived verdict, confidence or basis actually changed. A claim PATCH that
cannot move a verdict does not bump the problem's version and invalidate every
ETag held on it.

**The sweep re-derives the verdict** of the problem it swept, also only if
changed. Its demotions are covered by this, and it is how a problem whose
stored verdict predates this ADR converges on the rule.

### §1b — Only a canaried trial's GT-3 can carry V:SOL

`isSolutionGate`: a GT-3 record qualifies only when it names a `trialId` of the
same problem whose canary battery is `complete`, meaning it passed in both
directions (`canaryBatteryStatus`, ADR-0033). FRAME-VISION: "a verifier without a
canary battery is itself an `open` claim." The sweep's demotion records name no
trial and can no longer carry a solution. `solutionGatePresent` replaces the
bare existence check on every path: clause recompute, direct `PATCH
problemVerdict`, and watch firing.

Writing a free-text GT-3 is **not refused**. It remains a legitimate record that
a check was performed, and the sweep writes them. It simply does not count.

The trial's `outcome` is **not** inspected. Which TRAIL outcomes are compatible
with "this run verified the solution" is a question this ADR does not settle.

### §2 — The confidence band is bounded by the gate

| Status | Old | New | Why |
|---|---|---|---|
| VRF | verified | verified | evidence ≥ medium and a passing verification record |
| DRV | moderate | moderate | derivation evidence required |
| RCL, ASR | **high** | **low** | admitted with no evidence any gate checks |
| CNJ | low | low | as before |
| UNK, OPN, RFT | speculative | speculative | as before |

No status maps to `high`. Earning it would need something the status does not
record, such as strength or independent methods, and until that is derived
nothing claims it. The enum value is kept because
`verifications.confidenceFromVerification` uses it.

`frame-vocabulary.md` §1.1 orders the quality axis `… DRV ≺ ASR ≺ RCL ≺ VRF`,
inherited from EPCL. That order is kept as provenance and is now stated not to
be the confidence order. Only VRF and DRV pass an evidence gate.

### §3 — Strength may not exceed its evidence type's tier

`evidenceStrengthCapErrors` (rule `evidence-strength-cap`, law
`ADR-0011:evidence-strength`). An authored strength may equal or lower the tier
`deriveEvidenceStrength` gives the type, and may not raise it. A type with no
tier (E:HEU, E:NIL) may carry none. The refusal lists the allowed strengths.
`measured` remains reachable from any `checked` or `witnessed` type, so binding
a computation to its host still works.

`E:AUT` moves from `checked` to `cited`. `E:COD` stays `checked`; whether code
that was never run deserves a rerun's tier is left open (§Not done).

### Migration 0055 (data only)

- `claims.confidence_level` is re-derived for every row whose stored band
  differs. `claims_stamp_write_path` is suspended for that one UPDATE and
  re-enabled in the same transaction. Left on, it would relabel every touched
  claim `direct` and destroy its real write path.
- `evidence.strength` is lowered to the type's tier where it exceeds it, and
  cleared on E:HEU and E:NIL. Nothing is raised. A claim whose declared
  `minStrength` was met only by such a row now surfaces as
  `min-strength-not-met` in conformance. That is correct, because the support
  was never what the row said.
- Both tables have FORCED RLS, so the migration declares the policy's operator
  role for its own transaction and clears it at the end.

Exercised on PostgreSQL 16 against a throwaway database migrated to 0054 and
seeded with stale bands, an over-tier `E:REF`, `E:AUT`/`checked`, a strength on
`E:HEU`, and weaker or null strengths that must be left alone. All outcomes were
as specified, `write_path` was preserved, and the trigger was re-enabled. That
run used the superuser role. The non-superuser owner path rests on the RLS
policy's `ops_admin` clause and was not separately executed.

## Not done, and why

- **No conformance detector for `evidence-strength-cap`.** The reconciler
  treats every `ADR-0011:evidence-strength` finding as grounds to demote the
  affected claim. For an over-tier evidence row that is the wrong correction:
  the row is wrong, and the claim may be well supported by other evidence. The
  rule is enforced on write and existing rows are clamped by 0055. A detector
  needs an evidence-subject finding and a reconciler rule that corrects the row
  rather than the claim.
- **No detector for the verdict.** `FRAME:problem-verdict` stays in
  `UNDETECTED_LAWS`; its rationale was corrected. It previously claimed the
  verdict was "derived on read", but it was derived on clause writes only.
- **The scheduled reconciler does not recompute verdicts.** It is report-only
  unless the operator enables enforcement ([ADR-0029](./0029-database-backstops-and-scheduled-reconciliation.md) property 4). A timer that
  rewrote verdicts would escalate past that switch. The sweep is the
  convergence path.
- **Trial outcome on the solution gate**, and **E:COD's tier** (see above).

## Consequences

- An agent that used to reach V:SOL by flipping clauses must now establish the
  claim each critical clause names, and file GT-3 against the trial that
  verified it with a two-way battery. The refusals say which step is missing.
- Stored verdicts written before this ADR may overstate until the problem is
  swept or one of its clauses or bound claims is written.
- `ProblemVerdictChanged.trigger` gains `claim-recompute` and `sweep`.
- The RH ledger's verdict is unchanged (`V:RUV`; none of its critical clauses is
  CS:SAT). Its 335 `high` bands become `low`, and its two `E:REF`/`checked` rows
  become `cited`.
