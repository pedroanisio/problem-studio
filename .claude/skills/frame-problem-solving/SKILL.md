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
    unreadCitations, potentialConflicts, coverage: "full" | "partial",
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
  { "problemId", "claimId", "members": ["<claimId>", …], "frameSessionId": "<optional>" }
```

`depends_on` claim-relationships are an **implicit** justification set and carry
the same gates:

```
POST /claim-relationships
  { "problemId", "fromClaimId", "toClaimId", "type": "depends_on",
    "frameSessionId": "<optional, transient — never stored>" }
```

Declaring `frameSessionId` opts the write into the disposition check. Omitting it
does **not** lift a quarantine — that is unconditional.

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
rule of the method stopped you.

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
| `VISION:methodic-doubt` | `use-forces-disposition` | `dispose_claim` | POST session-assessments for `claimIds`, then replay |
| `reference-policy:STRICT` | `reference-exists` | `create_referent` | Create the named referent, then retry |

`violations[].allowed[]` carries the legal target values when a rule defines a
closed set. **An empty `allowed[]` means terminal** — no target is reachable, so
do not retry with a different value.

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
- **Never report partial coverage as full.** If a sweep returns
  `coverage: "partial"`, say so and resume from the frontier.

## Reading the ledger

| Need | Call |
|---|---|
| Session slate + review queue | `GET /frame-sessions/{id}/slate` |
| Everything about a problem | `GET /problems/{id}/dossier` |
| What to attempt next | `GET /problems/{id}/frontier` |
| Next-researcher handoff | `GET /problems/{problemId}/brief` |
| Metrics / generativeness | `GET /problems/{problemId}/metrics` · `/generativeness` |
| Live enums + transition matrix | `GET /frame/vocabulary` |
| Error class reference | `GET /errors/{error_class}` |
| RDF projection / SPARQL | `GET /problems/{problemId}/export` · `POST /problems/{problemId}/rdf/query` |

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
