---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5.2 via Claude Code"
  date: "2026-12-09"
---

# Refusals, and the move that clears each

Part of the [frame-problem-solving skill](../SKILL.md). Read this when a write is
refused and the move is not obvious from `remediation` alone.

Dispatch on `remediation.action`; `law` says which rule of the method stopped
you, and `violations[].rule` says which clause of it. This table is the common
set. `GET /frame/laws` is the complete and authoritative one — resolve an
unfamiliar `law` there rather than guessing from its name.

## Epistemic refusals

| `law` | `violations[].rule` | `remediation.action` | Your move |
|---|---|---|---|
| `C2` | `claim-evidence-law` | `add_evidence` | POST evidence of a type in `acceptableEvidenceTypes`. For `VRF` that is medium strength or better; for `DRV`, `E:DRV` or stronger; for `RFT`, `E:CTR` |
| `C2` | `claim-verification-record` | `record_verification` | POST a verification with `result: true`, then replay |
| `C5` | `claim-dag-acyclic` · `justification-acyclic` | `abandon` | The edge cannot exist. Restructure the proof |
| `ADR-0003:claim-transition-matrix` | `claim-transition-matrix` | `supersede_instead` | Leaving `VRF` by any route but refutation: record the replacing claim and move this one to phase `SUP` |
| `ADR-0003:claim-transition-matrix` | `claim-transition-matrix` | `abandon` | The claim is `RFT`, which is terminal. Its correction is a new claim |
| `ADR-0003:claim-state-legality` | `claim-state-legality` | `correct_field` | The (status, phase) pair is illegal. The usual cause is `RFT` sent without `lifecyclePhase` set to `SUP` — send both in one write |
| `ADR-0003:transition-provenance` | `transition-provenance-required` | `correct_field` | Resend with `changedByAgentId` |
| `ADR-0011:falsifier-admission` | `falsifier-admission` | `correct_field` | Restate the falsifier as what would show the claim false, not as the claim |
| `ADR-0011:evidence-strength` | `min-strength-not-met` | `raise_strength` | Add evidence at or above `minStrength` |
| `ADR-0011:evidence-strength` | `evidence-strength-environment` | `correct_field` | `measured` evidence must carry an `environment` object |
| `ADR-0011:evidence-strength` | `evidence-strength-cap` | `correct_field` | The `strength` you sent exceeds what the evidence type supports. Send one from `allowed`, or omit it to take the type's tier |
| `ADR-0011:evidence-lifecycle` | `evidence-void-note-required` | `correct_field` | Resend with `voidNote`: what failed, when, found how |
| `ADR-0011:evidence-lifecycle` | `evidence-void-terminal` | `abandon` | A voided harness never returns. Record new evidence |
| `VISION:contradiction` | `conflict-quarantine` | `resolve_conflict` | Resolve the `contradicts` edge holding `claimIds`, then replay |
| `VISION:contradiction` | `conflict-already-resolved` | `abandon` | The edge is settled. A recurrence is a new `contradicts` edge |
| `VISION:methodic-doubt` | `use-forces-disposition` | `dispose_claim` | Dispose `claimIds` as `accepted` in the `frameSessionId` the envelope names, then replay the identical write |
| `VISION:methodic-doubt` | `session-required` | `dispose_claim` | Your write named **no** session. Open or name your own, dispose `claimIds` in it, resend with `frameSessionId` |
| `FRAME:session-boundary` | `session-boundary-stability` | `correct_field` | A claim of this problem is `VRF` with phase `CTD`. Settle that contest, then close |
| `FRAME:problem-verdict` | `problem-verdict-law` | `correct_field` | The problem verdict you sent is not yet earned; each violation names a missing requirement |
| `FRAME:problem-verdict` | `clause-satisfaction-unbacked` | `correct_field` · `add_evidence` · `resolve_conflict` | A verdict-critical clause may be `CS:SAT` only while bound to an established claim. Fix `claimId`, or establish the named claim (VRF/DRV), or resolve its quarantine |
| `ADR-0008:grounded-obstruction-triage` | `obstruction-triage` | — | An obstruction is a barrier (`blocks`) or a bypass (`defeats`), never both |
| `reference-policy:STRICT` | `reference-exists` | `create_referent` | Create the referent the envelope names (`resource`, `businessKey`), then retry |

The two `dispose_claim` refusals differ by whether a session came back in the
envelope. `remediation.frameSessionId` present: that session has not accepted the
premise. Absent: you leaned on a claim without saying who is leaning.

`contested` is a disposition, and it is not `accepted`: a premise you contested
is refused exactly like one you never reviewed.

## Refusals about the write, not the epistemics

| `code` | Status | `remediation.action` | `retryable` | Your move |
|---|---|---|---|---|
| `ER:DUP` | 409 | `use_existing` | no | The row already exists; `remediation.id` is it. For a claim, an identical canonical statement is already in this problem — use that claim. For a session assessment, `PATCH` the existing one |
| `ER:VER` | 409 | `reread_retry` | yes | Another writer moved the row. Re-read it, re-apply your change on top of what is there now, retry with the new `ETag` |
| `ER:PRE` | — | `reread_retry` | **no** | Your `If-Match` was malformed, or you sent one for a row that has no version. Retrying sends the same bad header — fix the call |
| `ER:LSE` | 409 | `wait_retry` | yes | Another session announced this work (`lease-held`). The envelope names the holder and `retryAfter` in seconds. Wait, work elsewhere — or write anyway: **a lease blocks nothing** |
| `ER:REF` | 422 | `create_referent` | no | A field names a row that does not exist |
| `ER:VAL`, `law: null` | 422 | `correct_field` | no | Schema validation. Each violation's `path` is the field and its `expected` lists the legal options |

## Reading `violations[]`

`violations[].allowed[]`, when present, carries the legal target values for the
field at `path`. It is not always present — the `claim-state-legality` refusal
for a bare `RFT` carries none — so do not wait for it.

`abandon` is the signal that no value will work: the move does not exist, so do
not retry with a different one. Restructure, or record a new row.

## What this API will not let you do

Treat each of these as the system working correctly:

- assert `VRF` because you are confident;
- build on a claim this session has not accepted;
- build on a claim quarantined by an unresolved contradiction;
- create a justification cycle;
- rewrite a `VRF` claim downward instead of superseding it;
- change an `RFT` claim's status at all — its correction is a *new* claim;
- un-void evidence, or void it without saying what failed;
- record a failed trial that names no failure mode and no insight;
- close a session while a claim is `VRF` and `CTD`.

The complement — what it *will* let you do, and should not be trusted to stop —
is "What the gates do not check" in [SKILL.md](../SKILL.md).
