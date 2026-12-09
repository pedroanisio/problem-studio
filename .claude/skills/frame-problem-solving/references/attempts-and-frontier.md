---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5.2 via Claude Code"
  date: "2026-12-09"
---

# Attempts and the frontier

Part of the [frame-problem-solving skill](../SKILL.md). Read this when planning
what to attempt, recording what was tried, or reading what is left.

**The frontier is derived, never authored.** You do not set a route's status;
you record constructions, directions, trials and obstructions, and the status
follows from them. That is why a failed attempt has to be recorded: an
unrecorded failure leaves the route looking untried, and the next agent walks
into the same wall.

## The four records

| Record | What it is | Moves the frontier by |
|---|---|---|
| Construction | a way of building the object, with its coverage | being the thing a status attaches to |
| Direction | a line of attack on a construction | linking trials to that construction |
| Trial | one attempt, with its outcome | its `outcome` and `failureMode` |
| Obstruction | a reason a construction cannot work, or a way round one | `blocks` (a barrier) or `defeats` (a bypass) |

```http
POST /constructions
{ "problemId": "<problemId>", "name": "circulant core", "inputSpec": "order n",
  "outputSpec": "a Hadamard matrix H(n)", "method": "search over circulant cores",
  "coverage": "n ≤ 100" }

POST /directions
{ "problemId": "<problemId>", "directionId": "D-circulant",
  "constructionId": "<constructionId>", "status": "FR:UNT",
  "label": "circulant cores up to order 100" }

POST /obstructions
{ "problemId": "<problemId>", "kind": "Computational",
  "description": "orbit count grows as n^4",
  "formalStatement": "cost(n) = Θ(n^4)", "severity": "Partial",
  "blocks": ["<constructionId>"] }

GET /problems/{id}/frontier
```

**Set `constructionId` when you create a direction.** A trial names a
direction in `discharges`; the direction names the construction it attacks. A
direction without a `constructionId` moves `directionFrontier` but reaches
`frontier` only if its id happens to equal a construction's id.

The trial body is in [SKILL.md](../SKILL.md) under "Record the attempt".

## What a trial does to the frontier

Evaluated top to bottom; the first match wins.

| Trial | Route becomes |
|---|---|
| `outcome` `TO:SOL` | `FR:SOL` |
| `outcome` `TO:EXC` | `FR:DED` |
| `failureMode.code` `FM:SUN` or `FM:SIN` (strategy unsound / incomplete) | `FR:DED` |
| `failureMode.code` `FM:KNG` or `FM:PRE` (knowledge gap / false prerequisite) | `FR:BLK` |
| `failureMode.code` `FM:CPX` (complexity barrier) | `FR:VIA` |
| `failureMode.code` `FM:EXE` or `FM:EXI` (execution error / incomplete) | `FR:RTY` |
| `outcome` `TO:PAR` | `FR:PRM` |
| `outcome` `TO:FAL` | `FR:RTY` |
| `outcome` `TO:DEF` | `FR:VIA` |
| `outcome` `TO:SUP` | nothing — the superseding trial governs |

So the `failureMode.code` you choose decides whether a route is dead or merely
worth retrying. `fault` must be honest for the same reason: blaming the strategy
(`FM:SUN`) for what was an execution error (`FM:EXE`) kills a live route.

An obstruction of severity `Blocking` makes each construction in `blocks`
`FR:DED`; `Partial` makes it `FR:BLK`. `Bypass` and `OpenBypass` obstructions
never block — they carry `defeats` (the barriers they get round) and return a
blocked route to `FR:RTY`. Sending `blocks` on a bypass, or `defeats` on a
barrier, is refused (`obstruction-triage`).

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

## Trial codes

The trial body takes these families. `GET /frame/vocabulary` serves each in full.

| Field | Codes |
|---|---|
| `strategy.type` | `ST:CON` construction · `ST:RED` reduction · `ST:DEC` decomposition · `ST:SEA` search · `ST:PRB` probabilistic · `ST:ALG` algebraic · `ST:OBS` obstruction · `ST:BND` bound · `ST:ANA` analogy · `ST:DEL` delegation · `ST:VER` verification |
| `strategy.novelty` | `NV:NEW` · `NV:VAR` variant · `NV:RTY` retry · `NV:ISO` isomorphic to an earlier attempt |
| `outcome` | `TO:SOL` solved · `TO:PAR` partial · `TO:FAL` failed · `TO:EXC` excluded · `TO:DEF` deferred · `TO:SUP` superseded |
| `failureMode.code` | `FM:SUN` · `FM:SIN` · `FM:PRE` · `FM:EXE` · `FM:EXI` · `FM:CPX` · `FM:KNG` · `FM:UND` undetermined |

`strategy.basis`, `execution.haltedReason` and the insight `type` and `scope`
are closed sets too; a wrong value is refused with the legal ones listed in the
violation's `expected`.

## Canaries

A verifier earns trust the way a claim does. Record on the trial
`canaries: [{ name, direction, passed }]` with `direction` ∈ `accept | reject`,
in **both** directions — one known-good input the verifier must admit, one
known-bad it must refuse. A one-directional battery is reported `incomplete`:
accepting known-good proves only that the verifier says yes, never that it can
say no. Five accept-canaries are still one direction. A trial with none is
reported `absent`.

## Handing the frontier on

A resumption is the frontier as *you* understood it when you stopped — what the
derived view cannot say: why a route looked promising, what not to repeat.

| Field | Holds |
|---|---|
| `nextAction` | the single next thing to do |
| `promising` · `dead` · `untried` | direction ids, as you would rank them |
| `doNotRepeat` | attempts that look tempting and are known not to work |

Only `problemId` is required; send whichever lists you can fill.

The next session names it in `resumptionId` when it opens. A resuming agent
reads it first and respects what it marks dead.
