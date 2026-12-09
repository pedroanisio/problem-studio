---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "scripts/generate_state_diagram.py"
  date: "2026-08-15"
---

# FRAME protocol — complete state diagram

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

state sets and the claim / frontier transition relations extracted from src/domain/frame-core.ts and src/generated/db/schema.ts · lanes: db 5, gate 25, system 13, derived 24, documented 20

## Enforcement lanes

| Lane | Meaning |
|---|---|
| `db` | database constraint or trigger holds it independently of the API |
| `gate` | write-path gate refuses the illegal move |
| `system` | performed by a system mutation that bypasses the authored write path |
| `derived` | recomputed by a read model; no row stores the result |
| `documented` | specified, but nothing in the system enforces it |

The `documented` lane is the honest one: those transitions are specified and nothing in the system holds them.

## Claim state legality — quality × lifecycle

*the product state (qualityStatus, lifecyclePhase)* — `src/domain/frame-core.ts isLegalClaimState · schema.ts claims_legal_state · static/refs/human-readable/frame-vocabulary.md §1.2`

A claim's state is the PAIR. The public five-name lifecycle (asserted / assumed / proven / refuted / superseded) and the confidence band are DERIVED views over it, never stored as the source of truth. `transient` marks VRF×CTD: legal to hold inside a session, refused at the session boundary — verified and contested at once is not a state a successor may inherit. This matrix is one of the few FRAME rules with a real database backstop: the CHECK constraint `claims_legal_state` holds all three reachability rules independently of the API.

| quality \ phase | ACT | CTD | SUP | VAC |
|---|---|---|---|---|
| `VRF` | `legal` | `transient` | `legal` | `legal` |
| `RCL` | `legal` | `legal` | `legal` | `legal` |
| `ASR` | `legal` | `legal` | `legal` | `legal` |
| `DRV` | `legal` | `legal` | `legal` | `legal` |
| `CNJ` | `legal` | `legal` | `legal` | `legal` |
| `UNK` | `legal` | `ILLEGAL` | `ILLEGAL` | `ILLEGAL` |
| `OPN` | `legal` | `ILLEGAL` | `legal` | `ILLEGAL` |
| `RFT` | `ILLEGAL` | `ILLEGAL` | `legal` | `ILLEGAL` |

## Trial outcome × failure mode → frontier status

*one executed trial, applied to the direction it discharged* — `src/domain/frame-core.ts trialToFrontierStatus (extracted, in evaluation order)`

ORDER IS SEMANTIC: the function returns on the first match. TO:SOL is tested before any failure mode, so a trial that solved the problem is not re-read as blocked or expensive merely because it also recorded one. Returning `null` — 'this outcome moves nothing' — is a distinct fact from FR:UNT, 'never attempted'. The previous fallthrough returned FR:UNT for every unhandled outcome, so a solved trial and an unattempted direction were indistinguishable in the read model: the ledger reported a history that never happened (ADR-0030).

| # | field | code | → frontier | note |
|---|---|---|---|---|
| `1` | `outcome` | `TO:SOL` | `FR:SOL` | `first match wins` |
| `2` | `outcome` | `TO:EXC` | `FR:DED` |  |
| `3` | `failureModeCode` | `FM:SUN | FM:SIN` | `FR:DED` |  |
| `4` | `failureModeCode` | `FM:KNG | FM:PRE` | `FR:BLK` |  |
| `5` | `failureModeCode` | `FM:CPX` | `FR:VIA` |  |
| `6` | `failureModeCode` | `FM:EXE | FM:EXI` | `FR:RTY` |  |
| `7` | `outcome` | `TO:PAR` | `FR:PRM` |  |
| `8` | `outcome` | `TO:FAL` | `FR:RTY` |  |
| `9` | `outcome` | `TO:DEF` | `FR:VIA` |  |
| `10` | `outcome` | `TO:SUP | unrecognised` | `(no move)` | `moves nothing — distinct from FR:UNT` |

## Claim — quality axis (`qualityStatus`)

*claims.quality_status* — `src/domain/frame-core.ts CLAIM_QUALITY_TRANSITIONS · ADR-0003 · static/refs/human-readable/frame-vocabulary.md §1.1`

Evidential strength, ordered UNK ≺ OPN ≺ CNJ ≺ DRV ≺ ASR ≺ RCL ≺ VRF, with RFT a separate terminal. ADR-0003 constrains exactly two statuses: VRF exits only by refutation or supersession, and RFT never changes status again. The other six are declared OPEN nodes — the ontology enumerates the states but legislates no transitions between them, and over-constraining here would be fabrication. They are drawn as one cluster; the JSON output expands it to all 48 concrete pairs.

### States

| State | Kind | Meaning |
|---|---|---|
| `RCL · ASR · DRV · CNJ · UNK · OPN` | cluster | open quality nodes — any → any; unconstrained beyond state legality. A new claim enters here at ASR — the claims.quality_status default — NOT at UNK; UNK is the vocabulary's 'no evidence either way' value, which the write path never assigns on its own |
| `VRF` | normal | Verified — proof object or verification trace |
| `RFT` | terminal | Refuted — terminal on the quality axis |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `OPEN*` | `OPEN*` | any → any | `gate` | no transition constraint beyond legality (ADR-0003 open node) | `src/domain/frame-core.ts claimTransitionErrors` |
| 2 | `OPEN*` | `VRF` | verify | `gate` | evidence of strength ≥ medium {E:PRF,E:CMP,E:ENM,E:REF,E:DRV,E:WIT} AND ≥1 Verification row with result=true AND the claim's declared minStrength floor is met | `src/domain/frame-core.ts assertClaimEvidenceConsistency + assertClaimVerificationConsistency` |
| 3 | `OPEN*` | `DRV` | derive | `gate` | derivation evidence E:DRV or stronger {E:PRF,E:CMP,E:ENM,E:DRV} | `src/domain/frame-core.ts assertClaimEvidenceConsistency` |
| 4 | `OPEN*` | `RFT` | refute | `gate` | counter-evidence E:CTR present; target phase must be SUP | `src/domain/frame-core.ts assertClaimEvidenceConsistency + isLegalClaimState` |
| 5 | `VRF` | `VRF` | re-verify | `gate` | the only self-transition the matrix keeps for VRF | `src/domain/frame-core.ts CLAIM_QUALITY_TRANSITIONS` |
| 6 | `VRF` | `RFT` | refute | `gate` | counter-evidence E:CTR — trusted knowledge falls only to counter-evidence | `src/domain/frame-core.ts claimTransitionErrors` |
| 7 | `VRF` | `OPEN*` | supersede | `gate` | ONLY via lifecyclePhase → SUP; any other demotion is a correction, and corrections are new claims (append-only) | `src/domain/frame-core.ts claimTransitionErrors (supersession escape hatch)` |
| 8 | `VRF` | `OPN` | sweep demotion | `system` | a depends_on / justification-set path reaches a claim that is RFT or lifecycle refuted|superseded — proved_now fails, so the claim is demoted with its invalid roots | `src/application/frame/sweep.ts:310 · src/domain/sweep.ts · ADR-0009` |
| 9 | `DRV` | `OPN` | sweep demotion | `system` | same rule: {VRF, DRV} are the demotable set | `src/domain/sweep.ts DEMOTABLE · ADR-0009` |
| 10 | `RFT` | `RFT` | terminal | `gate` | RFT is terminal even under supersession; its correction is a NEW claim | `src/domain/frame-core.ts claimTransitionErrors` |

## Claim — lifecycle axis (`lifecyclePhase`)

*claims.lifecycle_phase* — `src/domain/frame-core.ts LIFECYCLE_PHASES · static/refs/human-readable/frame-vocabulary.md §1.2`

Orthogonal to the quality axis: this one says whether the claim is in play, not how well it is supported. Only the SUP boundary is enforced — the write path treats phase → SUP as the escape hatch that admits any status. The remaining edges are documented terminality with nothing holding them.

### States

| State | Kind | Meaning |
|---|---|---|
| `ACT` | initial | Active — current and under consideration (DB default) |
| `CTD` | normal | Contested — a contradicting claim exists; resolution pending |
| `SUP` | terminal | Superseded — replaced by a stronger claim |
| `VAC` | terminal | Vacuous — preconditions unsatisfiable; trivially true |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `ACT` | `CTD` | contradiction raised | `system` | a contradicts ClaimRelationship names this claim | `src/application/crud/factory.ts raiseConflict · ADR-0014` |
| 2 | `CTD` | `ACT` | conflict resolved | `gate` | the contradicts edge carries a resolution AND this claim has no OTHER unresolved conflict | `src/application/frame/conflicts.ts · ADR-0014` |
| 3 | `ACT` | `SUP` | supersede | `db` | supersededBy must be set (DB CHECK); admits any quality status | `schema.ts lifecycle_superseded_requires_replacement` |
| 4 | `CTD` | `SUP` | supersede | `db` | same; a contested claim may be retired rather than resolved | `schema.ts lifecycle_superseded_requires_replacement` |
| 5 | `ACT` | `VAC` | vacate | `documented` | preconditions shown unsatisfiable, so the claim is trivially true | `static/refs/human-readable/frame-vocabulary.md §1.2 — no gate, no constraint` |
| 6 | `CTD` | `VAC` | vacate | `documented` | same | `static/refs/human-readable/frame-vocabulary.md §1.2 — no gate, no constraint` |
| 7 | `SUP` | `SUP` | terminal | `documented` | documented terminal; nothing refuses a write out of SUP | `static/refs/human-readable/frame-vocabulary.md §1.2` |
| 8 | `VAC` | `VAC` | terminal | `documented` | documented terminal; nothing refuses a write out of VAC | `static/refs/human-readable/frame-vocabulary.md §1.2` |

## Claim — quarantine (`quarantined`)

*claims.quarantined* — `ADR-0014 · FRAME-VISION §Contradiction Is an Event`

System-set, never authored. A quarantined claim cannot serve as a premise: it is held, not judged, and its epistemic state is untouched. Both parties to the contradiction are held — FRAME does not guess which side is wrong.

### States

| State | Kind | Meaning |
|---|---|---|
| `free` | initial | Usable as a premise |
| `held` | normal | Quarantined — unusable as a premise until every conflict naming it is resolved |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `free` | `held` | conflict raised | `system` | a contradicts edge is written; BOTH endpoints are set quarantined and the mutation is audited with actor=conflict, axis=quarantine | `factory.ts raiseConflict` |
| 2 | `held` | `free` | last conflict resolved | `system` | the resolving edge is stamped AND the claim participates in no other unresolved contradicts edge | `src/application/frame/conflicts.ts` |
| 3 | `held` | `held` | still held | `system` | another unresolved conflict remains | `src/application/frame/conflicts.ts` |

## Claim — bounded review (`dirty`)

*claims.dirty / claims.dirtied_at* — `ADR-0013 · ADR-0022`

The mechanism that makes review bounded rather than total. Dirt cascades along the dependents edge, so changing one claim marks everything that leans on it. Cleanliness is per-session: `dirtied_at` is compared against the acting session's revalidation watermark, so one session's sweep cannot shrink another session's queue.

### States

| State | Kind | Meaning |
|---|---|---|
| `clean` | initial | Revalidated — not in this session's review queue |
| `dirty` | normal | Dirty — changed since this session last revalidated |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `clean` | `dirty` | cascadeDirty | `system` | the claim, its evidence, its justification sets or its state changed — the transitive closure over dependents is marked, not just the touched row | `factory.ts cascadeDirty · src/application/frame/merge.ts` |
| 2 | `dirty` | `clean` | sweep revalidation | `system` | the sweep clears `dirty` but KEEPS `dirtied_at`, so 'how long has this been wrong' survives the clear | `src/application/frame/sweep.ts:373` |
| 3 | `clean` | `clean` | still dirty for you | `derived` | dirtied_at ≥ another session's watermark: cleared globally, queued locally | `src/application/frame/slate.ts · ADR-0022` |

## Session disposition toward a claim

*session_assessments.disposition* — `ADR-0007 · ADR-0021 · law VISION:methodic-doubt`

One row per (session, claim). Orthogonal to the claim's own state, which only evidence may move. Disposition is session-relative BY DEFINITION — an acceptance recorded in another session says nothing about this one, and treating it as global would reopen exactly the hole ADR-0021 closed.

### States

| State | Kind | Meaning |
|---|---|---|
| `unreviewed` | initial | Unreviewed — what a fresh session inherits for every claim |
| `accepted` | normal | Accepted — the only disposition that admits the claim as a premise |
| `contested` | normal | Contested — reviewed and rejected by this session |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `unreviewed` | `accepted` | accept | `gate` | recorded by the acting session; required before this session may use the claim as a premise (use forces disposition) | `enforceDispositionGate` |
| 2 | `unreviewed` | `contested` | contest | `gate` | recorded by the acting session with a rationale | `enforceDispositionGate` |
| 3 | `accepted` | `contested` | revoke | `gate` | a session may withdraw its own acceptance | `CRUD PATCH /session-assessments` |
| 4 | `contested` | `accepted` | re-accept | `db` | same row, updated; one row per (session, claim) is held by a unique index | `schema.ts session_assessments_session_claim_uq` |

## Contradiction — the conflict edge

*claim_relationships[type=contradicts].conflict_resolution* — `ADR-0014 · law VISION:contradiction`

Resolution order is prescribed, not free: scope repair first (one side was true of its own source, time or environment), supersession next, refutation last — reserved for claims false within their own stated scope. The resolution is stamped on the edge itself so the conflict cannot silently recur; a recurrence is a NEW edge.

### States

| State | Kind | Meaning |
|---|---|---|
| `open` | initial | Unresolved — conflict_resolution IS NULL; both endpoints quarantined |
| `scope-repair` | terminal | Resolved — scope repair — each side was true of its own validity context |
| `supersession` | terminal | Resolved — supersession — one side replaced the other |
| `refutation` | terminal | Resolved — refutation — one side is false within its own stated scope |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `open` | `scope-repair` | resolve | `gate` | preferred: repair the validity context of one side | `src/application/frame/conflicts.ts` |
| 2 | `open` | `supersession` | resolve | `gate` | second choice: one claim replaces the other | `src/application/frame/conflicts.ts` |
| 3 | `open` | `refutation` | resolve | `gate` | last resort: drives the loser's quality status to RFT | `src/application/frame/conflicts.ts` |
| 4 | `scope-repair` | `scope-repair` | terminal | `gate` | re-resolving is refused (rule conflict-already-resolved); a recurrence is a new edge | `src/application/frame/conflicts.ts` |

## Evidence — admissibility lifecycle

*evidence.lifecycle* — `ADR-0011 · FRAME-VISION v2 (Evidence has strength)`

Evidence is never deleted, only voided — a retracted paper must stay visible as the reason a claim once stood. Admissible support requires supports=true AND lifecycle≠voided, so voiding a row can demote every claim resting on it.

### States

| State | Kind | Meaning |
|---|---|---|
| `valid` | initial | Valid — counts toward the strength floor while it supports |
| `voided` | terminal | Voided — retained for the audit trail; props nothing up |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `valid` | `voided` | void | `gate` | the source was retracted, the computation was wrong, or the witness failed to reproduce | `CRUD PATCH /evidence` |
| 2 | `voided` | `voided` | terminal | `derived` | kept for the record; isAdmissibleSupport already excludes it | `src/domain/frame-core.ts isAdmissibleSupport` |

## Clause — check status (`clauseStatus`)

*clauses.status* — `src/domain/frame-core.ts CLAUSE_STATUSES · static/refs/human-readable/frame-vocabulary.md §4.2`

The unit the problem verdict is computed from. Verdict-critical types are CL:UNV, CL:EXT and CL:POST; confidence = satisfied / critical over exactly those. Note what is NOT here: FRAME enumerates these four statuses and enforces NO transition relation between them — any status may be written over any other. Every edge below is therefore `documented`, and that is a real gap, not a rendering choice.

### States

| State | Kind | Meaning |
|---|---|---|
| `CS:UCK` | initial | Unchecked — no verification act has touched this clause |
| `CS:SAT` | normal | Satisfied — counts toward verdict confidence |
| `CS:VIO` | normal | Violated — any verdict-critical CS:VIO invalidates V:SOL outright |
| `CS:UPV` | normal | Unprovable — checked, and shown not decidable by the available means |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `CS:UCK` | `CS:SAT` | check passes | `documented` | a verification act satisfied the clause | `static/refs/human-readable/frame-vocabulary.md §4.2 — no transition gate exists` |
| 2 | `CS:UCK` | `CS:VIO` | check fails | `documented` | a verification act violated the clause | `static/refs/human-readable/frame-vocabulary.md §4.2 — no transition gate exists` |
| 3 | `CS:UCK` | `CS:UPV` | undecidable | `documented` | shown unprovable by the available means | `static/refs/human-readable/frame-vocabulary.md §4.2 — no transition gate exists` |
| 4 | `CS:SAT` | `CS:VIO` | re-check fails | `documented` | a later check overturns the satisfaction | `static/refs/human-readable/frame-vocabulary.md §4.2 — no transition gate exists` |
| 5 | `CS:VIO` | `CS:SAT` | repaired | `documented` | the construction was fixed and re-checked | `static/refs/human-readable/frame-vocabulary.md §4.2 — no transition gate exists` |
| 6 | `CS:UPV` | `CS:SAT` | new method | `documented` | a stronger tool decided what was unprovable before | `static/refs/human-readable/frame-vocabulary.md §4.2 — no transition gate exists` |

## Problem — verdict (`problemVerdict`)

*problems.problem_verdict* — `src/domain/frame-core.ts deriveProblemVerdictFromClauses + problemVerdictErrors · EPCL §5.2 · static/refs/human-readable/frame-vocabulary.md §3.1`

Two families that behave differently under recompute. V:SOL / V:RUV / V:UNA are DERIVED from verdict-critical clause satisfaction. V:IMP / V:ENC / V:OPN are JUDGMENT verdicts — asserted determinations about a problem for which no solution object is constructed, which clause progress does not speak to, so the recompute PRESERVES them rather than clobbering them to V:UNA. Only a full verified solution dominates a judgment verdict. Every judgment verdict carries a write gate that no amount of clause progress can satisfy.

### States

| State | Kind | Meaning |
|---|---|---|
| `V:UNA` | initial | Unable to determine — also the honest floor: no critical clauses, or a critical CS:VIO |
| `V:RUV` | normal | Recalled — unverified — ≥1 verdict-critical clause unchecked, or GT-3 never fired |
| `V:SOL` | absorbing | Solved — dominates every judgment verdict |
| `V:IMP` | normal | Impossible — judgment verdict; preserved under recompute |
| `V:ENC` | normal | Exists, no construction — judgment verdict; preserved under recompute |
| `V:OPN` | normal | Open in the field — judgment verdict; preserved under recompute |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `V:UNA` | `V:RUV` | clauses appear | `derived` | critical > 0 and not every critical clause is CS:SAT | `src/domain/frame-core.ts deriveProblemVerdictFromClauses` |
| 2 | `V:RUV` | `V:SOL` | GT-3 fires | `gate` | confidence = 1.0 AND no critical clause is CS:VIO AND ≥1 GT-3 GateRecord exists for the problem — full clause satisfaction WITHOUT the gate derives V:RUV, naming the missing gate | `src/domain/frame-core.ts problemVerdictErrors (frame-method §3.1)` |
| 3 | `V:RUV` | `V:UNA` | clause violated | `derived` | any verdict-critical clause goes CS:VIO | `src/domain/frame-core.ts deriveProblemVerdictFromClauses` |
| 4 | `V:SOL` | `V:UNA` | solution invalidated | `gate` | a verdict-critical clause goes CS:VIO — solInvalidated makes V:SOL unwritable | `src/domain/frame-core.ts problemVerdictErrors` |
| 5 | `V:UNA` | `V:IMP` | assert impossible | `gate` | a cited impossibility theorem WITH authors, year and a formal statement (EPCL RULE V-3/P-1, E-4) | `src/domain/frame-core.ts problemVerdictErrors` |
| 6 | `V:UNA` | `V:ENC` | assert existence | `gate` | a Proved existence proof, its parameterRange, the problem's parameterRange, an EXPLICIT coversParameterRange assertion (keyword presence is not entailment) and proofVerified | `src/domain/frame-core.ts problemVerdictErrors (EPCL AX-7/VU-2)` |
| 7 | `V:UNA` | `V:OPN` | assert open | `gate` | ≥1 reference establishing the problem is open in the field | `src/domain/frame-core.ts problemVerdictErrors (EPCL RULE V-7)` |
| 8 | `V:IMP` | `V:IMP` | preserved | `derived` | the clause-driven recompute may not clobber a judgment verdict | `src/domain/frame-core.ts isJudgmentVerdict` |
| 9 | `V:OPN` | `V:SOL` | solved anyway | `derived` | a complete, non-invalidated, GT-3-gated solution dominates any asserted judgment | `src/domain/frame-core.ts deriveProblemVerdictFromClauses (fullSolution)` |
| 10 | `V:IMP` | `V:SOL` | solved anyway | `derived` | same domination rule — the construction refutes the judgment | `src/domain/frame-core.ts deriveProblemVerdictFromClauses (fullSolution)` |
| 11 | `V:UNA` | `V:SOL` | watch fires | `derived` | a monitor watch with effect=solves-problem produces a V:SOL delta — still subject to the GT-3 gate on write | `src/domain/frame-core.ts monitorWatches` |

## Direction — frontier status (`frontierStatus`)

*directions.status (stored) vs. deriveDirectionFrontier (authority)* — `src/domain/frame-core.ts deriveDirectionFrontier + trialToFrontierStatus · ADR-0030 · TRAIL §10.2`

The stored column is NOT the authority. `directions.status` is authored at plan time and only the watch-delta path ever moves it, so it shadows a value the trial records already imply — the ungated mirror layer FRAME-VISION forbids. The derivation is the authority; the stored value is reported beside it and any disagreement is FLAGGED as drift rather than silently resolved. The first real trial outcome always displaces the authored guess, however decisive that guess claimed to be; after that, decisiveness decides: FR:UNT ≺ FR:VIA ≺ FR:RTY ≺ FR:PRM ≺ FR:BLK ≺ FR:DED ≺ FR:SOL. FR:SOL is FRAME's only extension to the frozen TRAIL value set — TRAIL has no member for a direction a trial has DISCHARGED, and without one a solved route reported as FR:UNT, never attempted.

### States

| State | Kind | Meaning |
|---|---|---|
| `FR:UNT` | initial | Untried — never attempted — distinct from 'attempted, moved nothing' |
| `FR:VIA` | normal | Viable — still open; a deferral or a complexity barrier preserves it |
| `FR:RTY` | normal | Retry — reinstatement candidate, or an execution fault worth re-running |
| `FR:PRM` | normal | Promising — a partial result landed |
| `FR:BLK` | normal | Blocked — a conditional barrier or a knowledge gap stands in the way |
| `FR:DED` | normal | Dead — excluded, or a Blocking barrier holds; sticky against demotion |
| `FR:SOL` | absorbing | Solved — a trial constructed AND verified a solution |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `FR:UNT` | `FR:SOL` | TO:SOL | `derived` | the trial constructed and verified a solution — every targeted clause at CS:SAT (TRAIL RULE TO-1) | `src/domain/frame-core.ts trialToFrontierStatus` |
| 2 | `FR:UNT` | `FR:DED` | TO:EXC / FM:SUN / FM:SIN | `derived` | the strategy is excluded, unsound, or provably incomplete for this target | `src/domain/frame-core.ts trialToFrontierStatus` |
| 3 | `FR:UNT` | `FR:BLK` | FM:KNG / FM:PRE | `derived` | a knowledge gap or a false prerequisite blocks it | `src/domain/frame-core.ts trialToFrontierStatus` |
| 4 | `FR:UNT` | `FR:VIA` | TO:DEF / FM:CPX | `derived` | deferred (TRAIL RULE TO-5 preserves it as viable) or stopped at a complexity barrier | `src/domain/frame-core.ts trialToFrontierStatus` |
| 5 | `FR:UNT` | `FR:RTY` | TO:FAL / FM:EXE / FM:EXI | `derived` | failed with an execution fault — the strategy was never actually tested | `src/domain/frame-core.ts trialToFrontierStatus` |
| 6 | `FR:UNT` | `FR:PRM` | TO:PAR | `derived` | a partial result; the direction is worth pursuing first | `src/domain/frame-core.ts trialToFrontierStatus` |
| 7 | `FR:UNT` | `FR:UNT` | TO:SUP / unknown | `derived` | moves NOTHING. TO:SUP is governed by the trial that superseded it, and an unrecognised code must never be laundered into a confident 'untried' | `src/domain/frame-core.ts trialToFrontierStatus returns null` |
| 8 | `FR:VIA` | `FR:PRM` | more decisive | `derived` | a later, more decisive outcome overwrites a weaker one | `src/domain/frame-core.ts FRONTIER_DECISIVENESS` |
| 9 | `FR:RTY` | `FR:DED` | more decisive | `derived` | same rule, so the result does not depend on trial order | `src/domain/frame-core.ts FRONTIER_DECISIVENESS` |
| 10 | `FR:PRM` | `FR:BLK` | more decisive | `derived` | same rule | `src/domain/frame-core.ts FRONTIER_DECISIVENESS` |
| 11 | `FR:DED` | `FR:SOL` | TO:SOL overrides | `derived` | FR:SOL is absorbing and dominates FR:DED — a constructed, verified solution is the counterexample to its own exclusion. BOTH ids stay in `basis`, so the reviewer sees the disagreement instead of inheriting the winner | `src/domain/frame-core.ts deriveFrontier` |
| 12 | `FR:DED` | `FR:RTY` | barrier defeated | `derived` | a VALIDATED Bypass (β=0) defeats the barrier — grounded reinstatement, written only over FR:UNT/FR:RTY so it is order-independent, and any undefeated barrier still governs | `src/domain/frame-core.ts deriveFrontier · ADR-0008 (Dung/Caminada grounded labelling)` |
| 13 | `FR:BLK` | `FR:PRM` | watch fires | `system` | a monitor watch with effect=unblocks-direction / advances-frontier writes resultingStatus ?? FR:PRM | `src/domain/frame-core.ts monitorWatches` |
| 14 | `FR:VIA` | `FR:DED` | watch excludes | `system` | effect=excludes-direction writes FR:DED | `src/domain/frame-core.ts monitorWatches` |
| 15 | `FR:SOL` | `FR:SOL` | absorbing | `derived` | no later trial moves a solved direction | `src/domain/frame-core.ts deriveFrontier` |

## FrameSession — the reasoning run

*frame_sessions.verdict / .termination_reason / .revalidated_at* — `ADR-0022 · SPARC §11 · frame-vocabulary §1.2 (session-boundary rule)`

A session is the unit that makes review bounded and re-entrant. Closing one is a gated act, not a timestamp: a session that records a verdict or a termination reason is REFUSED (422) while any claim of its problem sits in the transient VRF×CTD state — verified and contested at once is a state no successor may inherit. TM-1 additionally requires GT-3 to have passed, with no exceptions.

### States

| State | Kind | Meaning |
|---|---|---|
| `open` | initial | Open — started_at set; verdict and termination_reason both null |
| `swept` | normal | Revalidated — revalidated_at set — this session's review watermark has moved |
| `closed` | terminal | Closed — verdict and/or termination_reason recorded |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `open` | `swept` | sweep | `system` | the enumeration sweep runs and stamps this session's watermark; before it, `started_at` is the fallback, which makes a fresh session's queue the changes made since it opened | `src/application/frame/sweep.ts · ADR-0022` |
| 2 | `swept` | `swept` | re-sweep | `system` | watermarks are per-session, so one sweep cannot shrink another session's queue | `src/application/frame/sweep.ts` |
| 3 | `open` | `closed` | close | `gate` | TM-1 solved+verified (requires GT-3) · TM-2 impossibility proved · TM-3 frontier exhausted · TM-4 resource limit · TM-5 user interrupt · TM-6 recognized open. REFUSED while any claim of the problem is VRF×CTD | `factory.ts:1437 assertStableAtSessionBoundary` |
| 4 | `swept` | `closed` | close | `gate` | same gate | `factory.ts:1437` |
| 5 | `closed` | `closed` | terminal | `documented` | a closed session is a historical record; the successor session is a new row that inherits nothing unreviewed | `FRAME-VISION §clean-slate rule` |

## Monitor watch — the deferred trigger

*watches.status* — `src/domain/frame-core.ts monitorWatches · WATCH_STATUSES`

A watch is how FRAME records 'this conclusion is contingent on something that has not happened yet'. It fires only on evidence that carries admissible strength: an observation tagged E:HEU or E:NIL is discarded and the watch stays pending, because a heuristic prioritizes investigation and does not prove.

### States

| State | Kind | Meaning |
|---|---|---|
| `pending` | initial | Pending — no usable observation yet |
| `triggered` | normal | Triggered — emits a frontier / verdict / fact delta |
| `dismissed` | terminal | Dismissed — skipped outright by the monitor |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `pending` | `triggered` | usable observation | `derived` | ≥1 observation whose evidenceType is NOT in {E:HEU, E:NIL} | `src/domain/frame-core.ts monitorWatches` |
| 2 | `pending` | `pending` | weak observation only | `derived` | every observation is E:HEU or E:NIL — the watch stays pending | `src/domain/frame-core.ts WEAK_MONITOR_EVIDENCE` |
| 3 | `pending` | `dismissed` | dismiss | `gate` | an operator judges the trigger no longer relevant | `CRUD PATCH /watches` |
| 4 | `dismissed` | `dismissed` | terminal | `derived` | a dismissed watch is skipped before its observations are even read | `src/domain/frame-core.ts monitorWatches` |

## Conformance finding — the self-audit row

*conformance_findings.resolved_at* — `ADR-0027 · src/domain/conformance.ts`

'This row's stored state is not supported by the record.' Written only by the reconciliation run — deliberately NOT a CRUD entity, because a client able to delete a conformance finding could erase the evidence of its own divergence. `observed_at` is never bumped on re-observation: 'how long has this been wrong' is the question that separates a fresh bug from rot.

### States

| State | Kind | Meaning |
|---|---|---|
| `open` | initial | Open — one open row per (problem, law, rule, subject) |
| `resolved` | terminal | Resolved — closed, never deleted |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `open` | `open` | re-observed | `db` | a later run derives it again — the row is NOT duplicated and its age is NOT reset | `schema.ts conformance_findings_open_uq (partial, resolved_at IS NULL)` |
| 2 | `open` | `resolved` | no longer derived | `system` | a later reconciliation run does not reproduce the finding | `src/application/frame/reconcile.ts` |
| 3 | `resolved` | `resolved` | terminal | `db` | the same divergence recurring later is a NEW row with its own age, not a resurrection | `schema.ts conformance_findings_open_uq` |

## Reason-DAG node verdict (`nodeVerdict`)

*reason DAG node resolution, inside one attempt* — `src/domain/frame-core.ts NODE_VERDICTS · static/refs/human-readable/frame-vocabulary.md §3.2`

Per-node resolution inside an attempt — do not conflate with the problem verdict. Roll-up rule: all verdict-critical leaves PROVED ⇒ problem V:SOL. FRAME enumerates these seven and enforces NO transition relation between them, so every edge here is `documented`. The set is drawn as the reachability it actually has: UNDETERMINED is the entry, everything else is an outcome of resolving the node.

### States

| State | Kind | Meaning |
|---|---|---|
| `UNDETERMINED` | initial | Undetermined — not yet resolved |
| `PROVED` | normal | Proved — the only verdict that feeds the V:SOL roll-up |
| `CONFIRMED` | normal | Confirmed |
| `PLAUSIBLE` | normal | Plausible |
| `IMPLAUSIBLE` | normal | Implausible |
| `REFUTED` | normal | Refuted |
| `UNREACHABLE` | normal | Unreachable — no path in the DAG reaches this node |

### Transitions

| # | From | To | Event | Lane | Guard | Source |
|---|---|---|---|---|---|---|
| 1 | `UNDETERMINED` | `PROVED` | resolve | `documented` | formally established | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 2 | `UNDETERMINED` | `CONFIRMED` | resolve | `documented` | checked, short of proof | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 3 | `UNDETERMINED` | `PLAUSIBLE` | resolve | `documented` | supported, not checked | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 4 | `UNDETERMINED` | `IMPLAUSIBLE` | resolve | `documented` | evidence leans against it | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 5 | `UNDETERMINED` | `REFUTED` | resolve | `documented` | shown false | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 6 | `UNDETERMINED` | `UNREACHABLE` | prune | `documented` | the DAG no longer reaches this node | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 7 | `PLAUSIBLE` | `CONFIRMED` | strengthen | `documented` | a check landed | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 8 | `CONFIRMED` | `PROVED` | strengthen | `documented` | a proof landed | `static/refs/human-readable/frame-vocabulary.md §3.2` |
| 9 | `PLAUSIBLE` | `REFUTED` | overturn | `documented` | counter-evidence landed | `static/refs/human-readable/frame-vocabulary.md §3.2` |
