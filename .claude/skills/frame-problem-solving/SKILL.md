---
name: frame-problem-solving
description: Operate a FRAME problem-solving session against the problem-studio API — a continuously recomputed proof ledger where claims earn truth status only through admissible evidence. Use when investigating a mathematical problem, research question, engineering problem, puzzle or case where the reasoning must be cumulative, inspectable, rerunnable and non-circular; when recording claims, evidence, verifications, justifications or contradictions; when starting or closing a research session; when running a sweep; or when a problem-studio write is refused and you must recover. Trigger on "start a FRAME session", "record this claim", "prove/refute this claim", "add evidence", "run a sweep", "review the slate", "resolve a contradiction", "what's the frontier", "problem studio", or any request to reason about a problem in a way that survives the session that produced it.
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-14"
---

# Operating FRAME

FRAME is a **proof ledger**, not a note store. Every claim carries a truth status
that is *derived from currently valid evidence*, and the ledger recomputes it.
`proved` is not a badge you assign — it is a conclusion the API lets you reach
only after the evidence exists.

**You do not need to memorise the discipline. The API enforces it.** Every rule
in [`FRAME-VISION.md`](../../../FRAME-VISION.md) that can be mechanised is a gate
on a write, and every refusal tells you the exact move that clears it. Your job
is to listen to the refusals rather than argue with them.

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
                   "acceptableEvidenceTypes": ["E:PRF", "E:CMP", "E:ENM", "E:REF", "E:DRV", "E:WIT"] }
}
```

`GET /errors/{error_class}` dereferences any envelope's `type`.
`GET /frame/vocabulary` serves the live enums, the claim transition matrix and
the event catalogue — read from the same constants the write path enforces, so
it cannot drift from what the API actually does.
`GET /frame/laws` dereferences the `law` field: every rule the API enforces,
with its title, the ADR or vision section that introduced it, and the
`violations[].rule` values it can emit. Both routes are public, so a refusal is
resolvable before you authenticate.

## The session loop

**1 — Open a session.** Every session starts from a clean epistemic slate.

```
POST /frame-sessions
  { "problemId", "agentId", "formalizationLevel": "FL-2", "startedAt": "<ISO>" }
```

**2 — Read the slate.** This is the Memento moment: what is known, what is
contested, what you must look at before leaning on anything.

```
GET /frame-sessions/{id}/slate
→ { frameSessionId, problemId,
    claims:      [{ claimId, statement, qualityStatus, sessionDisposition, … }],
    reviewQueue: [ … ] }
```

`sessionDisposition` ∈ `unreviewed | accepted | contested` and is **orthogonal**
to `qualityStatus`. A claim `proved` in a prior session loads `unreviewed` here:
inheriting the record is not inheriting belief.

**3 — Dispose the review queue.** `reviewQueue` is bounded on purpose — critical
∪ dirty ∪ quarantined claims. You are not asked to re-review the whole ledger.

```
POST /session-assessments
  { "frameSessionId", "claimId", "disposition": "accepted" | "contested", "rationale": "…" }
```

**4 — Do the work** (next section).

**5 — Sweep.** Revalidate broadly, under a budget, before you close.

```
POST /problems/{id}/sweep
  { "frameSessionId": "…", "weakestLink": false, "budget": 500 }
→ { demotions, contested, staleDefeats, falsifiers, uncertifiedNegatives,
    unreadCitations, unlinkedExecutionEvidence, canaryBatteries,
    potentialConflicts, coverage: "full" | "partial",
    frontier: { quotationsRemaining }, quotations: { … }, sweptAt }
```

**`coverage: "partial"` is not a failure and must never be reported as full.**
It means the budget ran out and the frontier was recorded; resume from it.

**6 — Close.** Record a `verdict` or `terminationReason` on the session. This is
refused (422) while any claim sits in the transient `VRF×CTD` state — a session
boundary is exactly where transient states must not survive.

## Recording work

### The canonical path to a proved claim

Four writes, in this order. Skipping one is refused with the instruction to do it.

```
1  POST /claims
     { "problemId", "agentId", "statement", "domainContext", "kind": "empirical",
       "falsifier": "<what would show this false — NOT a restatement>" }

2  POST /evidence
     { "problemId", "claimId", "supports": true, "kind": "derivation",
       "evidenceType": "E:PRF", "addedByAgentId", "addedAt": "<ISO>", "note" }

3  POST /verifications
     { "claimId", "verifiedByAgentId", "verifiedAt": "<ISO>",
       "verificationMethod": "CAS recheck", "result": true,
       "confidenceFromVerification": "verified" }

4  PATCH /claims/{id}
     { "qualityStatus": "VRF", "changedByAgentId": "<agent>" }
```

Step 2 proves the claim *can* be verified; step 3 proves someone *did*. If you
try step 4 early you get `add_evidence`, then `record_verification` — follow them
in order and you arrive deterministically.

### Justification (Division + Order)

A claim is proved when **at least one** of its justification sets is fully
proved. Within a set: AND. Across sets: OR — a goal reachable five ways is
settled by any one of them.

```
POST /justification-sets
  { "problemId", "claimId", "members": ["<claimId>", …], "frameSessionId": "<REQUIRED>" }
```

`depends_on` claim-relationships are an **implicit** justification set and carry
the same gates:

```
POST /claim-relationships
  { "problemId", "fromClaimId", "toClaimId", "type": "depends_on",
    "frameSessionId": "<REQUIRED — recorded on the row>" }
```

`frameSessionId` is **required** on both, and every member must be `accepted` in
that session (see "Leaning on a claim" below). It is stored, not consumed: the
ledger can say which session leaned on which premise. Omitting it does not lift
a quarantine either — that gate is unconditional and fires first.

Cycles are structurally rejected. There is no field to correct: the edge cannot
exist, so the remediation is `abandon`. Restructure the proof.

### Contradiction is an event, not a failure

Asserting `type: "contradicts"` quarantines **both** claims — neither can serve
as a premise until resolved. Resolve by **scope repair first**: usually one side
was true of its source, time or environment.

```
POST /claim-relationships/{id}/resolve-conflict
  { "resolution": "scope-repair" | "supersession" | "refutation", "note": "…" }
```

Refutation is reserved for a claim false *within its own stated scope*. Reaching
for it first is the most common modelling error in this system.

## The refusals you will meet

Each row is a real gate. Dispatch on `remediation.action`; `law` tells you which
rule of the method stopped you. The table below is the common set; `GET
/frame/laws` is the complete, authoritative one, so resolve an unfamiliar `law`
there rather than guessing from its name.

That route also reports `coverage`. Read `undetected` as **unchecked, never
clean**: those laws are enforced on the HTTP write path and nowhere else, so a
row that got in another way is not reported by anything. `fullBackstops` is
**0** — three laws have a database constraint and not one of them is fully held
by it, so do not read `withBackstop` as protection.

| `law` | `violations[].rule` | `remediation.action` | Your move |
|---|---|---|---|
| `C2` | `claim-evidence-law` | `add_evidence` | POST evidence with a type from `acceptableEvidenceTypes` |
| `C2` | `claim-verification-record` | `record_verification` | POST a verification with `result: true` |
| `C5` | `claim-dag-acyclic` · `justification-acyclic` | `abandon` | The edge cannot exist. Restructure. |
| `ADR-0003:claim-transition-matrix` | `claim-transition-matrix` | `supersede_instead` | Do not rewrite the claim — supersede it (or refute with `E:CTR`) |
| `ADR-0003:claim-state-legality` | `claim-state-legality` | `correct_field` | Pick a state from `violations[].allowed[]` |
| `ADR-0011:falsifier-admission` | `falsifier-admission` | `correct_field` | Restate the falsifier so it does not echo the claim |
| `ADR-0011:evidence-strength` | `min-strength-not-met` | `raise_strength` | Add evidence at or above `minStrength` |
| `ADR-0011:evidence-strength` | `evidence-strength-environment` | `correct_field` | `measured` evidence must bind its `environment` |
| `ADR-0011:evidence-lifecycle` | `evidence-void-terminal` | `abandon` | A voided harness never returns. Record new evidence. |
| `VISION:contradiction` | `conflict-quarantine` | `resolve_conflict` | Resolve the `contradicts` edge, then replay |
| `VISION:methodic-doubt` | `use-forces-disposition` | `dispose_claim` | POST session-assessments for `claimIds` in the named `frameSessionId`, then replay |
| — | `lease-held` (`ER:LSE`, 409) | `wait_retry` | Another session is already working on this subject. The envelope names the holder and `retryAfter`. Wait, work elsewhere — or proceed anyway: **a lease blocks nothing** |
| `VISION:methodic-doubt` | `session-required` | `dispose_claim` | Your write named NO session. Declare your own, dispose `claimIds` in it, resend with `frameSessionId` |
| `reference-policy:STRICT` | `reference-exists` | `create_referent` | Create the named referent, then retry |

`violations[].allowed[]` carries the legal target values when a rule defines a
closed set. **An empty `allowed[]` means terminal** — no target is reachable, so
do not retry with a different value.

### Two refusals that are about the write, not the epistemics

| `code` | `remediation.action` | `retryable` | Your move |
|---|---|---|---|
| `ER:VER` | `reread_retry` | yes | Another writer moved the row. Re-read it, re-apply your change on top of what is there now, retry with the new `ETag`. |
| `ER:PRE` | `reread_retry` | **no** | Your `If-Match` was malformed, or you sent one for a row that has no version. Retrying sends the same bad header — fix the call. |

## Writing safely when you are not alone

**The row's `version` is its `ETag`.** Every read and every successful write
returns `ETag: "<version>"`. Echo it in `If-Match` and your write applies only
while the row is still where you left it.

```text
GET  /claims/{id}                 → 200, ETag: "7"
PATCH /claims/{id}  If-Match: "7" → 200, ETag: "8"   (applied)
PATCH /claims/{id}  If-Match: "7" → 409 ER:VER       (someone else got there)
```

Omitting `If-Match` writes unconditionally. That is legal, and for a lone
operator it is harmless. **If another agent may touch the same row, omitting it
is the difference between a refusal and a silent loss** — the lost write still
returns `200`, still increments `version`, and leaves an audit trail that looks
intact. Nothing downstream will ever tell you.

Send the header. Handle `ER:VER` by re-reading, not by retrying the same body
against a row you have not looked at.

**It guards one row, not an invariant.** A problem's graph is guarded separately:
a gated write locks its problem before reading, so two concurrent writes can no
longer jointly close a cycle neither closes alone. The loser waits and is then
refused on the merits (`justification-acyclic`), not aborted. Writes to different
problems still run concurrently.

## Leaning on a claim: declare your session

**A write that leans on a claim must name the session doing the leaning, and that
session must have reviewed the claim.**

| Write | Needs `frameSessionId` |
|---|---|
| `POST`/`PATCH /justification-sets` | **yes** |
| `POST`/`PATCH /claim-relationships` with `type: depends_on` | **yes** |
| `contradicts` · `implies` · `supports` | no — and none is stored |
| `POST /claims` · `/evidence` · `/verifications` | no |

The order is always: **open a session → dispose each premise `accepted` → write.**

```text
POST /frame-sessions                                    → fs-7
POST /session-assessments {frameSessionId: fs-7,
                           claimId: C, disposition: accepted}
POST /justification-sets  {claimId: GOAL, members: [C],
                           frameSessionId: fs-7}         → 201
```

Two refusals, both `dispose_claim`, distinguished by whether a session came back:

- **`frameSessionId` present** (`use-forces-disposition`) — dispose those claims
  in that session, replay the identical write.
- **`frameSessionId` ABSENT** (`session-required`) — you named no session at all.
  Declare your own, dispose the claims there, resend with the field.

`accepted` is not a formality. It means *this session accepts the existing
evidence and proof path without reopening it*. A claim can be `proved` and still
`unreviewed` by you — inheriting the record is not inheriting belief.

The session is recorded on the row, so the ledger can answer which session leaned
on which claim. `contradicts` records none: it is ungated because recording a
contradiction is how a quarantine gets resolved, and a session there would imply
a review that never happened.

## Hard rules

These are not style preferences. Violating them corrupts the ledger.

- **Agent confidence is not evidence.** Your certainty, a vote, a consensus, or a
  reasoning trace may prioritise investigation. None can promote a claim. Only
  admissible evidence moves truth status.
- **No claim without a falsifier.** Admission rejects a falsifier that restates
  the claim. An unfalsifiable claim is one the sweep can never touch — the most
  dangerous kind of memory, not the strongest.
- **Cited ≠ verified.** A result recalled from a source is `RCL`, not `VRF`. Only
  in-session proof or computation reaches `VRF`.
- **A restatement that widens scope is a NEW claim**, entering `open` with its own
  falsifier. Never edit a settled claim into a broader one. Exclusions are the
  claims most often quoted beyond their scope.
- **`measured` binds its environment.** A timing or a resource ceiling is a fact
  about a host and a budget; a sweep that forgets this "refutes" results that
  merely changed machines.
- **Demotion is normal.** A claim that was proved may return to `open` when its
  evidence is voided or a dependency stops holding. That is the ledger working,
  not an error. Voiding evidence demotes to `open` — **never** to `refuted`: a
  bad harness does not make true mathematics false, it makes it unsupported.
- **Name the run behind your evidence.** `E:CMP` and `E:ENM` assert that a
  machine ran. Pass `trialId` on the evidence so the ledger can say *which*
  execution produced it — otherwise the sweep reports it under
  `unlinkedExecutionEvidence`, and the record cannot distinguish your computation
  from an assertion. Optional by design: a hand derivation or a pinned citation
  has no run behind it, and neither is reported.
- **Record your canaries on the trial.** A verifier earns trust the way a claim
  does: `canaries: [{ name, direction: "accept" | "reject", passed }]`, in **both
  directions** — one known-good input it must admit, one known-bad it must refuse.
  A one-directional battery is reported `incomplete`: accepting known-good proves
  only that the verifier says yes, never that it can say no. Five accept-canaries
  are still one direction.
- **Never report partial coverage as full.** If a sweep returns
  `coverage: "partial"`, say so and resume from the frontier.

## Your review queue is yours

`GET /frame-sessions/{id}/slate` returns `reviewQueue` = **critical ∪ quarantined
∪ changed-since-I-last-revalidated**. Sweeping *as your session* advances only
your watermark:

```text
POST /problems/{id}/sweep {frameSessionId: fs-7}   → fs-7.revalidatedAt moves
```

Another agent's sweep does NOT empty your queue. A sweep with no
`frameSessionId` settles the problem-level flag but counts as nobody's review —
if you are sweeping as part of a session, say so.

**The queue is a priority hint, not the safety net.** Claims changed before your
session opened are not in it; they load `unreviewed`, and the premise gate is
what actually stops you leaning on them. Never treat "not in my queue" as
"reviewed".

## An agent's record is derived

`totalAssertions` · `confirmedAssertions` (VRF/DRV) · `refutedAssertions` (RFT) ·
`disputedAssertions` (quarantined) are **computed from the claims** and refused
on write (422). They are states, not totals — resolving a conflict lowers
`disputedAssertions`.

`trustScore` is **always null**. A score needs a weighting policy, which is an
operator decision; inventing one would be exactly the asserted-not-derived
failure this system exists to prevent. Do not report it as a number, and do not
compute your own and present it as the ledger's.

## Not duplicating another agent's work

**Before an expensive job, take a lease. It stops nobody — that is the point.**

```text
POST /leases {problemId, subjectType: "claim", subjectId: C,
              frameSessionId: fs-7, ttlSeconds: 2400,
              note: "running heesch-sat to level 7"}
  → 201  you have announced it
  → 409 ER:LSE  someone else is on it: the envelope names the holder and
                retryAfter (seconds until it frees)
```

`POST /leases/{id}/renew` · `POST /leases/{id}/release` (holder only) ·
`GET /problems/{id}/leases` (who is on what, live only).

**A lease is advisory and authorizes nothing.** The claim stays writable by
anyone, including you after a 409. Expired leases are freely reclaimable, so a
dead agent can never strand a subject. Never plan around a lease keeping someone
out — it will not, and the day it did, a forgotten lease would freeze the ledger.
Re-acquiring your own lease is idempotent; renewing an EXPIRED one is refused
(re-acquire instead).

## Learning that your premises moved

**Poll your feed instead of re-reading the slate.**

```text
GET /frame-sessions/{id}/feed[?after=<cursor>&limit=50]
→ { watchedClaims, cursor, hasMore,
    events: [{ id, eventName, occurredAt, claimIds }] }
```

It returns only events touching claims **you disposed** — evidence, verifications,
justification sets, edges, conflicts, sweep demotions, and `LeaseAcquired` on a
claim you are watching. `watchedClaims: 0` means you have disposed nothing, so an
empty feed is correct, not broken.

Pass the returned `cursor` back as `after` to poll. An empty page does NOT
advance the cursor, so idling cannot skip an event. An unknown cursor is a 422 —
never guess one.

When an event names a claim you accepted, **re-review it before leaning on it
again**: your disposition is now older than the claim.

## Reading the ledger

| Need | Call |
|---|---|
| Session slate + review queue (YOURS — see below) | `GET /frame-sessions/{id}/slate` |
| Everything about a problem | `GET /problems/{id}/dossier` |
| What to attempt next | `GET /problems/{id}/frontier` |
| Next-researcher handoff | `GET /problems/{problemId}/brief` |
| Metrics / generativeness | `GET /problems/{problemId}/metrics` · `/generativeness` |
| Live enums + transition matrix | `GET /frame/vocabulary` |
| Every enforced law + coverage gap | `GET /frame/laws` |
| Who changed a claim (and whether it was the system) | `GET /claim-audit-log?limit=200` |
| Does the record still support what is stored? | `POST /problems/{id}/reconcile` |
| What has diverged, and for how long | `GET /problems/{id}/conformance-findings?state=open` |
| Is this deployment healthy? | `GET /system/state` |
| Error class reference | `GET /errors/{error_class}` |
| RDF projection / SPARQL | `GET /problems/{problemId}/export` · `POST /problems/{problemId}/rdf/query` |

## Reading the frontier

`GET /problems/{id}/frontier` returns **two** derived views. Read both; they
answer different questions.

```jsonc
{ "problemId": "…",
  "frontier": [                 // per CONSTRUCTION — from obstructions + trials
    { "strategy": "<constructionId>", "status": "FR:SOL",
      "basis": ["<obstruction/trial ids that set it>"], "priority": null, "note": "…" }],
  "directionFrontier": [        // per DIRECTION — from the trials that discharged it
    { "directionId": "D-reduction", "status": "FR:SOL",
      "storedStatus": "FR:UNT", "drift": true, "basis": ["<trial ids>"], "label": "…" }]}
```

**Statuses.** `FR:UNT` untried · `FR:VIA` viable · `FR:PRM` promising ·
`FR:RTY` retry · `FR:BLK` blocked · `FR:DED` dead · `FR:SOL` solved.
Pursue in the order `FR:PRM > FR:RTY > FR:VIA > FR:UNT`; never re-attempt an
`FR:DED` route without new information; `FR:SOL` is discharged — it is done, not
available. `FR:SOL` is FRAME's extension to the TRAIL value set, so a client
that switches exhaustively on the six TRAIL statuses needs a case for it.

**`FR:UNT` means untried, and only that.** Before v9.7.0 it was also what an
outcome with no mapping fell through to, so a solved direction was reported
identically to one nobody had attempted. If you are reading an older instance,
`FR:UNT` alongside a non-empty `basis` is the tell: something was tried.

**`drift: true` is a finding, not noise.** `status` is derived from the trials
and is authoritative. `storedStatus` is the authored `directions.status` column,
which only a watch delta moves. When they disagree the stored plan has fallen
behind what was actually executed — report it, and trust `status`.

**A trial reaches the construction frontier through its direction.** `discharges`
names a `directionId`, and that direction's `constructionId` names the
construction it attacks. If you author a direction without a `constructionId`,
its trials move `directionFrontier` but reach `frontier` only when the direction
id happens to equal a construction id. Set `constructionId` when you create the
direction:

```jsonc
POST /directions
{ "problemId": "…", "directionId": "D-reduction",
  "constructionId": "<the construction this direction attacks>",
  "status": "FR:UNT", "label": "reduction to a Turyn-type object" }
```

## When the system changes a claim underneath you

Not every change to your claims has an author. The sweep demotes a claim from
`VRF` to `OPN` when its support collapses, and that is recorded — since v9.3.0 —
in `claim-audit-log` as a row with **no `changedByAgentId`**:

```jsonc
{ "previousQualityStatus": "VRF", "newQualityStatus": "OPN",
  "systemActor": "sweep", "law": "ADR-0011:evidence-lifecycle",
  "reason": "…", "metadata": { "causes": ["<the voided evidence ids>"] } }
```

Branch on `systemActor` being present. There is nobody to ask, so resolve `law`
at `GET /frame/laws` to learn which rule forced it and read `metadata.causes` for
the rows responsible. Exactly one actor is ever named — never both, never neither
— and a database constraint holds that, not just application code.

Claims also carry `writePath`: `'api'` if the row came through this service,
`'direct'` if it did not, `null` if it predates v9.3.0. A `'direct'` row on a
ledger you are reasoning over means something wrote around the gates, and none
of the laws below were checked for it. Guide:
[docs/guides/ledger-integrity.md](../../../docs/guides/ledger-integrity.md#who-changed-a-claim-the-audit-log).

## Checking your own work

`POST /problems/{id}/reconcile` asks the question the write gates never do: given
what is stored **right now**, does the record still support it? Run it after a
session that voided evidence, resolved a contradiction, or superseded a claim —
the gates check writes going in, not the state they leave behind.

It is **report-only** unless the operator enabled enforcement, so it is safe to
run: nothing is mutated and you get a list of divergences keyed by law. Asking
for `posture: "enforce"` on a server that has not enabled it is refused rather
than quietly downgraded, so a 200 always means what it says.

**Read a small `divergent` count carefully.** `GET /system/state` reports
`divergence.uncheckedLaws` — the laws no detector decides. Zero findings for
those means *unchecked*, not *clean*. Nine of the fifteen laws are in that list
today.

Since v9.6.0 the database itself refuses a proved claim with nothing supporting
it, so some illegal states can no longer be written at all — but only the
EXISTENCE of evidence is held there. Wrong grade, insufficient strength, a
missing verification record, cycles and undisposed premises are still
detect-only. A deployment may also run reconciliation on a schedule, so a claim
you left in a divergent state can be demoted between your sessions; the audit row
(`systemActor: "reconcile"`) is how you find out why.

## Transport

HTTP + JSON. Auth is `Authorization: Bearer <jwt>`; multi-tenant deployments also
take `x-tenant`. `GET /openapi.json` is the full contract; `/docs` and `/redoc`
render it. Dev server `:8080`, composed stack `:8086`.

**An MCP server for problem-studio exists in the frame-sdk monorepo**
(`@problem-studio/mcp`, 20 tenant tools over this API — create/read records,
sweep, merge, resolve_conflict; tool errors render Law/rule/allowed). Use it
when operating through an MCP host; otherwise drive the HTTP API directly as
this skill describes. The backend itself is additionally an MCP
*client* of doc-ray for citation resolution (`POST /quotations/{id}/resolve`,
ADR-0005), which turns a pinned citation into a read receipt with a match result.
A reference that was never opened is a pointer, not evidence.

## What this API will not let you do

Treat each of these as the system working correctly:

- assert `VRF` because you are confident;
- build on a claim this session has not reviewed, when you declared the session;
- build on a claim quarantined by an unresolved contradiction;
- create a justification cycle;
- rewrite a `VRF` claim downward instead of superseding it;
- change an `RFT` claim's status at all — its correction is a *new* claim;
- un-void evidence;
- close a session while a claim is in a transient state.

The ledger preserves memory without preserving dogma. Everything in it stays
contestable — including a refutation. What persists is provenance.
