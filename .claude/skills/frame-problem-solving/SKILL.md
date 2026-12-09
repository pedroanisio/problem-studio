---
name: frame-problem-solving
description: Operate a FRAME problem-solving session against the problem-studio API — a continuously recomputed proof ledger where claims earn truth status only through admissible evidence. Use when investigating a mathematical problem, research question, engineering problem, puzzle or case where the reasoning must be cumulative, inspectable, rerunnable and non-circular; when recording claims, evidence, verifications, justifications, attempts or contradictions; when proving, deriving, refuting or superseding a claim; when starting, resuming, closing or handing off a research session; when running a sweep; or when a problem-studio write is refused and you must recover. Trigger on "start a FRAME session", "record this claim", "prove/refute this claim", "add evidence", "log this attempt", "run a sweep", "review the slate", "resolve a contradiction", "what's the frontier", "close the session", "problem studio", or any request to reason about a problem in a way that survives the session that produced it.
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5.2 via Claude Code"
  date: "2026-12-09"
---

# Operating FRAME

FRAME is a **proof ledger**, not a note store. Every claim carries a truth status
that is *derived from currently valid evidence*, and the ledger recomputes it.
`VRF` is not a badge you assign — it is a conclusion the API lets you reach only
after the evidence exists.

**The API enforces every rule of [`FRAME-VISION.md`](../../../FRAME-VISION.md)
that has been mechanised, and each refusal names the move that clears it.** Listen
to the refusals rather than argue with them. But not every rule is mechanised:
[what the gates do not check](#what-the-gates-do-not-check) is short, and inside
it the discipline is yours alone.

Every request below is shown as it is sent. Each request block is checked
against the served OpenAPI contract, and each recipe and refusal sequence is run
against the write path, by `test/routes/skill-frame-walkthrough.test.ts`.

## The prime directive

```
branch on `code` · dispatch on `remediation.action` · retry iff `retryable`
NEVER parse `detail` for control flow
```

`detail` is one sentence for a human. The machine contract is `code`, `law`,
`violations[]` and `remediation`. If you find yourself regex-ing an error
message, stop — the field you want already exists.

Every rejected write returns RFC 9457 `application/problem+json`:

```json
{
  "code": "ER:VAL",
  "law": "C2",
  "detail": "VRF requires evidence of strength ≥ medium (…)",
  "violations": [{ "path": "/qualityStatus", "rule": "claim-evidence-law", "expected": "…" }],
  "remediation": { "action": "add_evidence", "claimId": "…",
                   "acceptableEvidenceTypes": ["E:PRF", "E:CMP", "E:ENM", "E:REF", "E:DRV", "E:WIT"] },
  "retryable": false
}
```

Three public routes resolve an envelope before you authenticate:
`GET /errors/{error_class}` (its `type`), `GET /frame/laws` (its `law` and the
rules each law emits) and `GET /frame/vocabulary` (live enums and the transition
matrix). The common refusals, with the move for each, are in
[references/refusals.md](references/refusals.md).

## Before the first write

HTTP + JSON. Send `Authorization: Bearer <jwt>` or `x-api-key: <key>`;
multi-tenant deployments also take `x-tenant`. `POST /auth/register` and
`POST /auth/login` return a `token` where self-service identity is enabled.
`GET /openapi.json` is the full contract (`/docs` and `/redoc` render it). Dev
server `:8080`, composed stack `:8086`.

A session needs a `problemId` and your `agentId`. Look before you create — a
second problem for the same question splits the ledger:

```http
GET /problems?limit=200

GET /agents?limit=200

POST /problems
{ "title": "Hadamard matrix of order 668", "domain": "combinatorics",
  "target": "construct H(668) or prove none exists" }

POST /agents
{ "type": "ai_model", "name": "<a stable name for you>" }
```

Lists return `{ items }`; filter problem-scoped ones with `?problem_id=<id>`.

**An MCP server for problem-studio exists in the frame-sdk monorepo**
(`@problem-studio/mcp`, tenant tools over this API — create/read records, sweep,
merge, resolve_conflict; tool errors render Law/rule/allowed). Use it when
operating through an MCP host; otherwise drive the HTTP API as this skill
describes. The backend is itself an MCP *client* of doc-ray for citation
resolution (`POST /quotations/{id}/resolve`, ADR-0005), which turns a pinned
citation into a read receipt with a match result.

## The session loop

**1 — Open a session.** Every session starts from a clean epistemic slate.

```http
POST /frame-sessions
{ "problemId": "<problemId>", "agentId": "<agentId>", "formalizationLevel": "FL-2",
  "startedAt": "<ISO-8601>" }
```

If the last session left a handoff (`GET /resumptions?problem_id=<id>`), read it
first and add `"resumptionId"` with its id — reading it is how you avoid
repeating a dead route. The id must be a real `resumptions` row.

**2 — Read the slate.** What is known, what is contested, what you must look at
before leaning on anything.

```http
GET /frame-sessions/{id}/slate
```

```text
{ frameSessionId, problemId,
  claims: [{ claimId, statement, qualityStatus, lifecyclePhase, lifecycleStatus,
             sessionDisposition, dispositionRationale?, assessmentId?, strengthNow? }],
  reviewQueue: [ … ] }
```

`sessionDisposition` ∈ `unreviewed | accepted | contested` and is **orthogonal**
to `qualityStatus`. A claim proved in a prior session loads `unreviewed` here:
inheriting the record is not inheriting belief.

**3 — Dispose the review queue.** `reviewQueue` is bounded on purpose — critical
∪ quarantined ∪ changed since this session last revalidated. It is a priority
hint, not the safety net: a claim outside it is still `unreviewed`, and the
premise gate is what stops you leaning on it.

```http
POST /session-assessments
{ "frameSessionId": "<sessionId>", "claimId": "<claimId>",
  "disposition": "accepted", "rationale": "re-read the proof; steps 1–4 hold" }
```

`accepted` means *this session accepts the existing evidence and proof path
without reopening it*; `contested` reopens the claim. There is one assessment per
(session, claim): a second `POST` returns `ER:DUP` with `use_existing` and the
row's `id`, and changing your mind is `PATCH /session-assessments/{id}`.

**4 — Do the work** — [Recording work](#recording-work).

**5 — Sweep** before you close — [Sweeping](#sweeping).

**6 — Close and hand off** — [Closing](#closing-and-handing-off).

## Reading a claim's state

Two axes are stored, and they are what you branch on:

| `qualityStatus` | | `lifecyclePhase` | |
|---|---|---|---|
| `VRF` | verified: evidence **and** a recorded verification | `ACT` | active |
| `DRV` | derived from other claims | `CTD` | contested |
| `RCL` | recalled from a source, not re-checked | `SUP` | superseded (terminal) |
| `ASR` | asserted — recorded, not established | `VAC` | vacuous (terminal) |
| `CNJ` · `OPN` · `UNK` | conjecture · open · unknown | | |
| `RFT` | refuted (terminal; always with `SUP`) | | |

A new claim comes back `ASR`: admitted, proved of nothing. Only `VRF` and `DRV`
are established. `lifecycleStatus` and `confidenceLevel` are display views
computed from the two axes — never send them, never branch on them. `quarantined: true` means an unresolved contradiction holds the
claim; `dirty: true` means something under it changed and the next sweep will
re-examine it.

## Recording work

Every status change names its author: a `PATCH` that moves `qualityStatus` or
`lifecyclePhase` without `changedByAgentId` is refused
(`transition-provenance-required`).

### Prove — `VRF`

Four writes, in this order. Skipping one is refused with the instruction to do it
(`add_evidence`, then `record_verification`).

```http
POST /claims
{ "problemId": "<problemId>", "agentId": "<agentId>", "statement": "17 is prime",
  "domainContext": "number theory", "kind": "empirical",
  "falsifier": "a divisor d of 17 with 1 < d < 17" }

POST /evidence
{ "problemId": "<problemId>", "claimId": "<claimId>", "supports": true,
  "kind": "computation", "evidenceType": "E:CMP",
  "addedByAgentId": "<agentId>", "addedAt": "<ISO-8601>", "note": "trial division 2..4, none divides" }

POST /verifications
{ "claimId": "<claimId>", "verifiedByAgentId": "<agentId>", "verifiedAt": "<ISO-8601>",
  "verificationMethod": "independent recheck in a second CAS", "result": true,
  "confidenceFromVerification": "verified" }

PATCH /claims/{id}
{ "qualityStatus": "VRF", "changedByAgentId": "<agentId>" }
```

Evidence proves the claim *can* be verified; the verification proves someone
*did*. When a recorded trial produced the evidence, add `"trialId"` with the
trial's id ([Record the attempt](#record-the-attempt)): `E:CMP`/`E:ENM` evidence
that names no run is admitted, and the sweep reports it. `falsifier` is required and must say what would show the claim false — one
that restates the claim is refused (`falsifier-admission`). Recording a statement
the problem already holds returns `ER:DUP` / `use_existing` with the existing
claim's `id`: use that claim, do not rephrase around the refusal.

The server grades each evidence row from its type — `E:PRF`/`E:DRV`/`E:WIT`
`witnessed`, `E:CMP`/`E:ENM` `checked`, `E:REF` `cited`. A claim created with
`minStrength` refuses `VRF` on weaker support (`raise_strength`). Evidence sent
with `"strength": "measured"` must carry an `environment` object: a timing is a
fact about a host and a budget.

### Derive — `DRV`

A claim that follows from other claims needs **both** a recorded structure and
its own evidence. The justification set records *why*; it promotes nothing.

```http
POST /justification-sets
{ "problemId": "<problemId>", "claimId": "<goalClaimId>",
  "members": ["<premiseClaimId>"], "frameSessionId": "<sessionId>" }

POST /evidence
{ "problemId": "<problemId>", "claimId": "<goalClaimId>", "supports": true,
  "kind": "derivation", "evidenceType": "E:DRV", "addedByAgentId": "<agentId>",
  "addedAt": "<ISO-8601>", "note": "from the premise, by the definition of prime" }

PATCH /claims/{id}
{ "qualityStatus": "DRV", "changedByAgentId": "<agentId>" }
```

Within a set: AND. Across sets of the same claim: OR — a goal reachable five ways
is settled by any one. `depends_on` claim-relationships form one implicit set
when a claim has no explicit ones. The set and the edge **lean** on their members
(the evidence and the `PATCH` do not): each needs `frameSessionId`, and every
member must be `accepted` in that session first; otherwise the refusal is `dispose_claim` (`session-required` when you named no
session, `use-forces-disposition` when you named one that has not accepted the
premise). Cycles are refused outright (`abandon`): restructure the proof.

What the set buys is the sweep: when a member is later refuted or superseded,
every claim whose sets all reach it is demoted for you.

### Refute — `RFT`

Counter-evidence first, then status **and** phase in one write. `RFT` alone is an
illegal state (`claim-state-legality`): a refuted claim is always `SUP`.

```http
POST /evidence
{ "problemId": "<problemId>", "claimId": "<claimId>", "supports": false,
  "kind": "witness", "evidenceType": "E:CTR", "addedByAgentId": "<agentId>",
  "addedAt": "<ISO-8601>", "note": "7 × 13 = 91" }

PATCH /claims/{id}
{ "qualityStatus": "RFT", "lifecyclePhase": "SUP", "changedByAgentId": "<agentId>" }
```

`RFT` is terminal — its correction is a *new* claim. Refute only a claim false
**within its own stated scope**; if it was true of an earlier commit, dataset or
bound, supersede it instead. A negative reached by exhausting a search should
carry its certificate (an UNSAT proof, a covering log) on the evidence:
`"certificateRef"` says where it lives and `"certificateManifestRoot"` is its
SHA-256 as 64 lowercase hex characters. Without one the sweep lists the evidence
under `uncertifiedNegatives`, because it can only be rechecked at full original
cost.

### Supersede

A `VRF` claim is never rewritten downward (`supersede_instead`). Record the claim
that replaces it, then retire the old one. It keeps its proof — it was never
false about its own context.

```http
PATCH /claims/{id}
{ "lifecyclePhase": "SUP", "supersededBy": "<newClaimId>",
  "supersessionReason": "context replaced: commit def456", "changedByAgentId": "<agentId>" }
```

A restatement that **widens** scope is the same move: a new claim with its own
falsifier, never an edit to a settled one.

### Cite — `RCL`

A source you have not opened is a pointer, not evidence. Record the work, the
citation, and — once you have actually read the passage — the receipt.

```http
POST /works
{ "kind": "book", "title": "An Introduction to the Theory of Numbers", "language": "en" }

POST /citations
{ "problemId": "<problemId>", "citingClaimId": "<claimId>", "citedWorkId": "<workId>", "kind": "supports" }

PATCH /citations/{id}
{ "readAt": "<ISO-8601 of when you read it>" }

POST /evidence
{ "problemId": "<problemId>", "claimId": "<claimId>", "supports": true, "kind": "citation",
  "evidenceType": "E:REF", "workId": "<workId>", "locator": "Theorem 71",
  "addedByAgentId": "<agentId>", "addedAt": "<ISO-8601>", "note": "statement matches verbatim" }

PATCH /claims/{id}
{ "qualityStatus": "RCL", "changedByAgentId": "<agentId>" }
```

A cited result is `RCL`. It becomes `VRF` only when you re-derive or recompute it
in session — and that is a rule you keep, not one the gate keeps for you.

### Void evidence

When a harness turns out to be wrong, void what it produced. The note is
required and the act is terminal.

```http
PATCH /evidence/{id}
{ "lifecycle": "voided", "voidNote": "off-by-one in the divisor loop; found on rerun 2026-12-09" }
```

Voiding marks the claim `dirty`; **the next sweep demotes it to `OPN`** — never to
`RFT`. A bad harness does not make true mathematics false, it makes it
unsupported. Record new evidence to restore it.

### Contradiction is an event, not a failure

```http
POST /claim-relationships
{ "problemId": "<problemId>", "fromClaimId": "<claimId>", "toClaimId": "<otherClaimId>",
  "type": "contradicts" }

POST /claim-relationships/{id}/resolve-conflict
{ "resolution": "scope-repair", "note": "the bound was established for the first 100 terms only" }
```

Asserting `contradicts` quarantines **both** claims: neither can be a premise
until resolved (`resolve_conflict`). `resolution` ∈ `scope-repair | supersession |
refutation` — reach for scope repair first; usually one side was true of its
source, time or environment.

**Resolving lifts the quarantine and records the outcome. It changes no claim.**
The supersession or refutation you decided on is your next write, by the recipes
above. A resolved edge cannot be resolved again; a recurrence is a new edge.

### Record the attempt

The map is made of attempts, including the ones that failed. Record each as a
trial: it is what the frontier is derived from, and what `trialId` on your
computed evidence points to.

```http
POST /trials
{ "problemId": "<problemId>", "agentId": "<agentId>", "frameSessionId": "<sessionId>",
  "timestamp": "<ISO-8601>",
  "strategy": { "type": "ST:SEA", "description": "exhaustive search over circulant cores",
                "basis": "SB:HEU", "novelty": "NV:NEW" },
  "execution": { "stepsCompleted": 2, "stepsTotal": 5, "haltedReason": "HR:CPX",
                 "steps": [{ "index": 0, "action": "enumerate orbits", "status": "DRV", "evidence": "E:CMP" }] },
  "outcome": "TO:FAL",
  "failureMode": { "code": "FM:CPX", "fault": "Strategy", "detail": "orbit count grows as n^4" },
  "insights": [{ "id": "I-1", "type": "IN:BND", "scope": "IS:FAM", "confidence": "E:CMP",
                 "statement": "no circulant core exists below order 100", "actionable": true }],
  "canaries": [{ "name": "accepts the known H(12)", "direction": "accept", "passed": true },
               { "name": "rejects a row-swapped non-Hadamard", "direction": "reject", "passed": true }] }
```

When the trial attacks a recorded direction, add `"discharges"` with its
`directionId` — that is how the attempt reaches the frontier.
A `TO:FAL` trial without a `failureMode` and at least one insight is refused:
failure is information, and an attempt that taught nothing was not recorded
honestly. `canaries` are how the verifier behind the run earns trust — one
known-good input it must admit **and** one known-bad it must refuse. Directions,
constructions, obstructions and the full code tables are in
[references/attempts-and-frontier.md](references/attempts-and-frontier.md).

## Sweeping

```http
POST /problems/{id}/sweep
{ "frameSessionId": "<sessionId>", "weakestLink": false, "budget": 500 }
```

Name your session: the sweep then advances *your* review watermark and records
each demotion as `contested` in it. Each field of the report is a question put to
you:

| Field | What it reports | Your move |
|---|---|---|
| `demotions` | claims moved to `OPN`, with `causes` | re-establish with new evidence, or leave open and say so |
| `contested` | the demoted claims, now `contested` in your session | they cannot be premises until you re-review them |
| `falsifiers` | claims with a `missing` or `vacuous` falsifier | restate the falsifier |
| `uncertifiedNegatives` | negative evidence with no certificate | record the certificate, or flag the result as expensive to recheck |
| `unreadCitations` | citations with no read receipt | read the source, then set `readAt` |
| `unlinkedExecutionEvidence` | `E:CMP`/`E:ENM` evidence naming no run | record the trial and set `trialId` |
| `canaryBatteries` | trials whose canary battery is `absent`, `incomplete` or `failing` | record canaries in both directions |
| `potentialConflicts` | same subject and predicate, different object, no edge | inspect; assert `contradicts` if real |
| `staleDefeats` | bypasses whose barrier no longer stands | review the obstruction |
| `coverage` · `frontier` | `partial` when `budget` ended first | **never report partial as full**; sweep again to resume |

The default pass demotes a claim whose evidence is all voided, and a `VRF`/`DRV`
claim whose every justification set reaches a refuted or superseded claim. It
does **not** cap a claim whose premise merely lost its support: `weakestLink:
true` does (a `VRF` needs every member of some set `VRF`; a `DRV` needs `VRF` or
`DRV`). It is opt-in because it is retroactive. `budget` bounds only external
re-verification (quotation rechecks); the structural pass always runs in full.

## Closing and handing off

Sweep, write the handoff, then close.

```http
POST /resumptions
{ "problemId": "<problemId>", "nextAction": "extend the search to order 200 with the orbit bound",
  "promising": ["D-reduction"], "dead": ["D-circulant"], "untried": ["D-williamson"],
  "doNotRepeat": ["exhaustive search without the orbit bound"] }

PATCH /frame-sessions/{id}
{ "verdict": "V:UNA", "terminationReason": "TM-4",
  "changeCondition": "a certificate for the order-100 negative would change this" }
```

| `verdict` | | `terminationReason` | |
|---|---|---|---|
| `V:SOL` | solved, every critical clause checked | `TM-1` | solution found and verified |
| `V:RUV` | recalled, not verified | `TM-2` | impossibility proved |
| `V:IMP` | impossible, by a cited theorem | `TM-3` | every frontier strategy exhausted |
| `V:ENC` | exists, no construction | `TM-4` | resource limit reached |
| `V:OPN` | open in the field | `TM-5` | interrupted by the user |
| `V:UNA` | unable to determine — always valid | `TM-6` | shown to be a recognised open problem |

`TM-3` says *you* ran out of strategies; `TM-6` says the *field* has not solved
it. On `TM-4` or `TM-5` the handoff is not optional in the method: the next
agent must be able to continue without loss.

The close is refused (`session-boundary-stability`) while any claim of the
problem is `VRF` with phase `CTD` — settle the contest first. The **problem's**
verdict is a separate, gated field (`problem-verdict-law`): `V:SOL` needs confidence 1, every
critical clause bound to a `VRF`/`DRV` claim, and a `GT-3` naming a two-way-canaried `trialId`.

**Then report what the ledger now says, not what you believe:** claims that
reached `VRF`/`DRV`/`RFT` (by id), what stayed open and why, every demotion and
its cause, whether sweep coverage was full, and the handoff's next action.

## What the gates do not check

Each of these was accepted by the API when tried. Nothing will stop you; the
record is only as honest as you are here.

- **The evidence tag is your word.** `E:CMP` asserts a machine ran; `E:REF`
  asserts a source says so. Text you generated without running anything is
  `E:HEU` at most. The API cannot tell — only `trialId` and a read receipt can.
- **A cited-only claim can reach `VRF`.** `E:REF` evidence plus a verification
  row passes the gate. Keep cited results at `RCL`, and set `minStrength` on a
  claim that must not rest on citation.
- **`RCL` is accepted with no citation at all.**
- **A session's `verdict` is not checked against anything.** `V:SOL` on a session
  that proved nothing is accepted. Choose the verdict the ledger supports;
  `V:UNA` is always valid.
- **A quarantined claim does not block the close**, and **a closed session still
  accepts writes.** Resolve contradictions before closing because the method
  says so, and stop writing to a session you have closed.

## Hard rules

Violating these corrupts the ledger, whether or not a gate notices.

- **Agent confidence is not evidence.** Your certainty, a vote, a consensus or a
  reasoning trace may prioritise investigation. None can promote a claim.
- **Atomic claims.** One checkable proposition per claim; a compound result is a
  goal claim with a justification set over its parts.
- **Write the falsifier before you look for evidence.** An unfalsifiable claim is
  one the sweep can never touch — the most dangerous kind of memory.
- **A negative states what it does not say.** "Nothing exists *in this family,
  below this bound*" is remembered as "nothing exists" unless the scope is in the
  statement. Exclusions are the claims most often quoted beyond their scope.
- **Demotion is normal.** A proved claim returning to `OPN` is the ledger
  working, not an error. Report it; do not quietly re-promote it.
- **Never retry a dead route without new information**, and never report partial
  sweep coverage as full.

## Reading the ledger

| Need | Call |
|---|---|
| Session slate + your review queue | `GET /frame-sessions/{id}/slate` |
| Everything about a problem | `GET /problems/{id}/dossier` |
| What to attempt next | `GET /problems/{id}/frontier` |
| Next-researcher handoff | `GET /problems/{problemId}/brief` |
| Live enums + transition matrix | `GET /frame/vocabulary` |
| Every enforced law + coverage gap | `GET /frame/laws` |
| Who changed a claim (and whether it was the system) | `GET /claim-audit-log?limit=200` |
| Does the record still support what is stored? | `POST /problems/{id}/reconcile` |

## Going deeper

| When | Read |
|---|---|
| A write was refused and the move is not obvious | [references/refusals.md](references/refusals.md) |
| Planning what to attempt; recording directions, constructions, obstructions; reading the frontier | [references/attempts-and-frontier.md](references/attempts-and-frontier.md) |
| **Any other agent may be writing to this problem** — `If-Match`, leases, the session feed, per-session review | [references/multi-agent.md](references/multi-agent.md) |
| A claim changed and nobody did it; checking the ledger still supports itself; what the database does and does not hold | [references/ledger-integrity.md](references/ledger-integrity.md) |
