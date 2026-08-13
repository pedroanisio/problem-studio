---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "External LLM analysis, operator-supplied (source model unrecorded); provenance header added by Claude Fable 5 via Claude Code"
  date: "2026-08-13"
role: source-document
note: >-
  Operator-supplied behavioral reconstruction of the FRAME ontology, based on
  a frame(4).owl export (a copy of static/refs/schemas/frame.owl at v1.0.0).
  This is the input document SURFACE_GAP_AUDIT.md audited the codebase
  against; kept verbatim for traceability. It is NOT a spec: where it
  disagrees with frame-schema.ts / frame-derive.ts / frame-method.md, the
  code and method spec win.
---

Yes. Based on `frame(4).owl`, I would model the system as a **research/verification process with several nested feedback loops**, not as one linear workflow.

One important constraint first: the OWL file defines the **entities, relations, classifications, and valid states**, but it does **not encode a complete temporal ordering**. So the graph below is a behavioral reconstruction from the ontology, with the relationships grounded in the file and the sequencing inferred from their semantics.

## The top-level flow I see

```text
┌───────────────────────────────────────────────────────────────────────┐
│ 1. FRAME THE PROBLEM                                                  │
│                                                                       │
│ Problem                                                               │
│   ├── FrameSession                                                    │
│   ├── Fact                                                            │
│   ├── Claim                                                           │
│   └── Clause                                                          │
└───────────────────────────────┬───────────────────────────────────────┘
                                ↓
┌───────────────────────────────────────────────────────────────────────┐
│ 2. UNDERSTAND THE STRUCTURE                                           │
│                                                                       │
│ StructuralScan                                                        │
│   └── targets S:A / S:C / S:I / S:M / S:O / S:R                     │
│                                                                       │
│ Produces/refines understanding of:                                    │
│   • claims                                                            │
│   • constraints                                                       │
│   • possible directions                                               │
└───────────────────────────────┬───────────────────────────────────────┘
                                ↓
┌───────────────────────────────────────────────────────────────────────┐
│ 3. BUILD THE FRONTIER                                                 │
│                                                                       │
│ Direction                                                             │
│                                                                       │
│ FR:UNT → FR:VIA → FR:PRM                                             │
│    │         │        │                                               │
│    │         │        └──── candidate for attack                     │
│    │         │                                                        │
│    │         ├──── FR:BLK                                             │
│    │         └──── FR:DED                                             │
│    │                                                                  │
│    └──────────── FR:RTY                                               │
└───────────────────────────────┬───────────────────────────────────────┘
                                ↓
┌───────────────────────────────────────────────────────────────────────┐
│ 4. DESIGN AN ATTACK                                                   │
│                                                                       │
│ ProposedTrial                                                         │
│       ↓                                                               │
│ Trial                                                                 │
│   ├── StrategyType                                                    │
│   ├── BreakthroughOperator                                            │
│   ├── Agent                                                           │
│   ├── Direction being discharged                                     │
│   └── GateRecord                                                      │
│          └── GT-1 … GT-5                                             │
└───────────────────────────────┬───────────────────────────────────────┘
                                ↓
                         EXECUTE TRIAL
                                ↓
┌───────────────────────────────────────────────────────────────────────┐
│ 5. OBSERVE THE RESULT                                                 │
│                                                                       │
│ TrialOutcome                                                          │
│   TO:SOL                                                              │
│   TO:PAR                                                              │
│   TO:FAL                                                              │
│   TO:DEF                                                              │
│   TO:SUP                                                              │
│   TO:EXC                                                              │
│                                                                       │
│ + FailureMode, if applicable                                          │
│                                                                       │
│       ┌────────────┬──────────────┬──────────────┐                    │
│       ↓            ↓              ↓              ↓                    │
│    Evidence     Finding      Obstruction    Construction/...          │
└───────┬────────────┬──────────────┬──────────────┬────────────────────┘
        │            │              │              │
        ↓            ↓              ↓              ↓
```

And this is where it becomes cyclical rather than linear.

---

# The central loop

I think this is the actual heart of FRAME:

```text
                         ┌───────────────┐
                         │    Problem    │
                         └───────┬───────┘
                                 │
                                 ▼
                       ┌─────────────────┐
                       │ Structural Scan │
                       └────────┬────────┘
                                │
                                ▼
                         ┌─────────────┐
                         │  Frontier   │
                         │ Directions  │
                         └──────┬──────┘
                                │
                                ▼
                       ┌────────────────┐
                       │ Proposed Trial │
                       └───────┬────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │ Gates / Preconditions│
                    └──────────┬──────────┘
                               │
                               ▼
                         ┌───────────┐
                         │   Trial   │
                         └─────┬─────┘
                               │
                  ┌────────────┼─────────────┐
                  │            │             │
                  ▼            ▼             ▼
              Success       Partial        Failure
                  │            │             │
                  │            │             ▼
                  │            │        Obstruction
                  │            │             │
                  │            │       ┌─────┴─────┐
                  │            │       ▼           ▼
                  │            │     Block       Retry
                  │            │    Direction    Direction
                  │            │
                  ▼            ▼
              Evidence      Construction
                  │          Reduction
                  │          FormalModel
                  │            │
                  └──────┬─────┘
                         ▼
                     Findings
                         │
                         ▼
                  Claim evaluation
                         │
                ┌────────┼────────┐
                ▼        ▼        ▼
             verify    dispute   refute
                │        │        │
                └────────┼────────┘
                         ▼
                 Knowledge state
                         │
                         ▼
                  Problem verdict
                         │
                ┌────────┼────────┐
                │        │        │
              solved    open   impossible/...
                │        │
                │        └────────────────────┐
                │                             │
                ▼                             ▼
             terminate                  new frontier
                                              │
                                              └──────→ ...
```

This is much closer to the **journey** you were saying was missing.

---

## 1. `Problem` is the process aggregate

The ontology strongly suggests that `Problem` is the root container.

It owns or connects to:

```text
Problem
 ├── Claim
 ├── Fact
 ├── Clause
 ├── Trial
 ├── Direction
 ├── Obstruction
 ├── Construction
 ├── Reduction
 ├── FormalModel
 ├── ProposedTrial
 ├── StructuralScan
 ├── BreakthroughClassification
 ├── Resumption
 ├── FrameSession
 ├── WatchCondition
 ├── Finding
 └── Limitation
```

So I would make:

[
Problem
]

the **BPMN process instance / case instance**.

Not `Claim`, not `Trial`.

A `Trial` is an activity inside the lifetime of a Problem.

---

# 2. There are actually several state machines inside the process

This is important. Don't make one monster BPMN state graph.

## Claim lifecycle

Your ontology has:

```text
ASR
CNJ
DRV
OPN
RCL
RFT
UNK
VRF
```

and explicitly defines:

```text
AssertedClaim
DerivedClaim
ConjecturalClaim
OpenClaim
RecalledClaim
RefutedClaim
UnknownClaim
VerifiedClaim
```

So conceptually:

```text
                       ┌──→ DRV ────┐
                       │            │
                  ┌──→ CNJ          │
                  │                 ▼
NEW → ASR ────────┼──────────────→ VRF
                  │                 ▲
                  ├──→ OPN ─────────┤
                  │                 │
                  ├──→ UNK          │
                  │                 │
                  └──→ RFT          │
                                    │
                              correction /
                              new evidence
```

I would **not** force an exact transition matrix from the OWL yet—the ontology enumerates states but does not declare legal transitions.

That transition matrix should become a new behavioral contract.

---

# 3. Direction has its own lifecycle

This one is especially important because it represents the **research frontier**.

You already have:

```text
FR:UNT     untried
FR:VIA     viable
FR:PRM     promising
FR:BLK     blocked
FR:DED     dead
FR:RTY     retry
```

So:

```text
                       ┌──── FR:PRM ─────→ Trial
                       │
FR:UNT ──→ FR:VIA ─────┤
                       │
                       ├──── FR:BLK
                       │        │
                       │        └── unblock ──→ FR:VIA
                       │
                       └──── FR:DED


Trial failure/revision
        │
        ▼
      FR:RTY
        │
        └──────────────→ Trial
```

Now suddenly a `Direction` isn't merely data.

It's a **work item moving through a lifecycle**.

---

# 4. `ProposedTrial → Trial` is a particularly strong transition

The ontology explicitly has:

```text
Trial
   executesProposal
       ↓
ProposedTrial
```

So I would distinguish:

```text
Intent                            Execution record

ProposedTrial  ── execute ──→     Trial
```

This is an excellent design decision.

It allows you to preserve:

[
\text{what we intended to do}
\neq
\text{what actually happened}
]

And a Trial has:

```text
agentOf
hasStrategyType
hasOperator
hasGateRecord
hasOutcome
hasFailureMode
dischargesDirection
```

This gives you almost an executable transition object:

[
Trial =
(
proposal,
agent,
direction,
strategy,
operator,
gates,
outcome
)
]

---

# 5. Gates are before/during execution

You have:

```text
Trial
 └── GateRecord
       ├── GT-1
       ├── GT-2
       ├── GT-3
       ├── GT-4
       └── GT-5
```

So I would model this in BPMN as explicit gateways:

```text
Proposed Trial
      │
      ▼
    GT-1
      │
    pass?
   /     \
 no       yes
 │         │
 halt     GT-2
            │
          pass?
           ...
            │
           GT-5
            │
            ▼
         Execute
```

Whether the five gates are strictly sequential cannot be established from this OWL alone.

But behaviorally, **GateRecord is clearly not just descriptive final data**. It records decision points in the journey.

---

# 6. Trials transform the frontier

There are two particularly revealing relations:

```text
Trial ── dischargesDirection ──→ Direction
```

and:

```text
Obstruction ── blocks ──→ Construction
```

with this ontology comment:

```text
Blocking → FR:DED
Partial  → FR:BLK on dependent directions
```

That is almost explicitly behavioral.

So a Trial produces information that mutates the frontier:

[
Trial_t
\rightarrow
Outcome
\rightarrow
Frontier_{t+1}
]

This means the process is fundamentally iterative:

[
F_{t+1}
=======

update(F_t, Trial_t)
]

where (F) is your research frontier.

That may actually be the most useful mathematical abstraction for the whole product.

---

# 7. Evidence does not directly become truth

This is one of the strongest behavioral rules in the ontology.

You explicitly encode:

```text
Evidence ── supports ──→ Claim

Evidence ── refutes ──→ Claim
```

but separately:

```text
Verification ── verifies ──→ Claim
```

And the ontology states that trusted knowledge exists only **after verification**.

So the flow should visibly preserve:

```text
Producer
   │
   ▼
Claim
 ASR / CNJ
   │
   ▼
Evidence collection
   │
   ├──── supports
   │
   └──── refutes
   │
   ▼
Verification
   │
   ▼
VRF
   │
   ▼
TrustedKnowledge
```

Not:

```text
Evidence → Fact
```

That distinction needs to exist in the process model, because it is one of FRAME's core semantics.

---

# 8. Findings sit between experimentation and knowledge

You've got:

```text
Finding ── findingTestsClaim ───────→ Claim

Finding ── findingSupportedByEvidence → Evidence
```

So I would put `Finding` here:

```text
Trial
   │
   ▼
Observation / result
   │
   ▼
Evidence
   │
   ▼
Finding
   │
   ├── tests Claim
   │
   └── supported by Evidence
   │
   ▼
Claim re-evaluation
```

This separates:

* raw evidence,
* interpreted result,
* proposition being tested.

That's very good process semantics.

---

# 9. Dispute/correction/resolution are not side tables

Your ontology includes:

```text
Dispute → Claim
ClaimCorrection → Claim
Claim → ClaimResolution
Verification → Claim
```

Those imply a second major loop:

```text
                      ┌─────────────┐
                      │    Claim    │
                      └──────┬──────┘
                             │
                      verification
                             │
             ┌───────────────┼──────────────┐
             │               │              │
             ▼               ▼              ▼
          verified         dispute        refuted
             │               │              │
             │               ▼              │
             │         ClaimCorrection      │
             │               │              │
             │               ▼              │
             │          revised claim       │
             │               │              │
             └───────────────┼──────────────┘
                             ▼
                      ClaimResolution
```

And there is an important pattern here:

```text
Trial ── supersedes ──→ Trial
```

with:

> corrections are new trials

That means the system apparently favors **append/new-version semantics** over mutating history.

That's critical to the journey model.

---

# 10. WatchCondition + Observation + Resumption gives you the long-lived loop

This may be the most interesting part.

You have:

```text
Problem
 └── WatchCondition

Observation
 └── observationFires → WatchCondition
```

with triggers:

```text
frontier-advance
new-construction
object-excluded
object-found
peer-review
other
```

and effects:

```text
advances-frontier
confirms-fact
excludes-direction
refutes-fact
solves-problem
unblocks-direction
```

plus statuses:

```text
pending
triggered
dismissed
```

and a `Resumption` entity.

So your process explicitly supports:

```text
                     no useful work remains
                              │
                              ▼
                      ┌─────────────┐
                      │    HALT     │
                      └──────┬──────┘
                             │
                     create watch(es)
                             │
                             ▼
                       WAITING STATE
                             │
                  external observation
                             │
                             ▼
                      WatchCondition
                       is triggered
                             │
                             ▼
                         Observation
                             │
                  ┌──────────┴──────────┐
                  │                     │
          changes knowledge       changes frontier
                  │                     │
                  └──────────┬──────────┘
                             ▼
                         Resumption
                             │
                             ▼
                      Structural Scan
                             │
                             ▼
                        new Trials
```

This turns FRAME from a finite workflow into a **persistent research process**.

That's a major architectural insight.

---

# So the complete behavioral architecture is approximately this

```text
                                  FRAME PROBLEM
                                       │
                                       ▼
                              ┌─────────────────┐
                              │  Frame Session  │
                              └────────┬────────┘
                                       │
                  ┌────────────────────┼─────────────────────┐
                  ▼                    ▼                     ▼
                Facts                Claims                Clauses
                  │                    │                     │
                  └────────────────────┼─────────────────────┘
                                       ▼
                              ┌─────────────────┐
                              │ Structural Scan │
                              └────────┬────────┘
                                       │
                                       ▼
                              ┌─────────────────┐
                              │    Frontier     │
                              │   Directions    │
                              └────────┬────────┘
                                       │
                                       ▼
                              ┌─────────────────┐
                              │ Proposed Trial  │
                              └────────┬────────┘
                                       │
                                  Gates GT-*
                                       │
                                       ▼
           Agent + Strategy + Operator → TRIAL
                                       │
                                       ▼
                                    Outcome
                                       │
             ┌─────────────────────────┼─────────────────────────┐
             ▼                         ▼                         ▼
          Evidence                 Obstruction               Construction
             │                         │                         │
             │                         ├── block/dead/retry      │
             │                         │       frontier          │
             ▼                         │                         ▼
          Finding                      │                     Reduction
             │                         │                     FormalModel
             ▼                         │                         │
           Claim ←─────────────────────┴─────────────────────────┘
             │
       ┌─────┼──────────────┐
       ▼     ▼              ▼
   verify  dispute        refute
       │     │              │
       │  correction        │
       │     │              │
       └─────┼──────────────┘
             ▼
        ClaimResolution
             │
             ▼
     update knowledge graph
             │
             ▼
      update Problem verdict
             │
       ┌─────┴────────────────────────────┐
       │                                  │
   TERMINAL                           NON-TERMINAL
       │                                  │
       ▼                                  ▼
 solved/impossible/...             update Frontier
                                          │
                                   ┌──────┴───────┐
                                   │              │
                               next trial        halt
                                   │              │
                                   │        WatchCondition
                                   │              │
                                   │          observation
                                   │              │
                                   │          Resumption
                                   │              │
                                   └──────────────┘
```

## I would model this with three complementary languages

Not one.

[
\boxed{
FRAME_{behavior}
================

BPMN
+
Statecharts
+
Event\ model
}
]

**BPMN** should describe the **Problem journey**: frame → scan → frontier → proposal → gates → trial → verification → decision → repeat/halt/resume.

**Statecharts** should describe the lifecycles of individual domain objects:

```text
Claim
Direction
WatchCondition
Problem
Trial
Clause
```

And an **event model** should capture what actually happened:

```text
ProblemOpened
ClaimAsserted
StructuralScanCompleted
DirectionProposed
TrialProposed
GatePassed
TrialStarted
TrialCompleted
EvidenceRecorded
FindingRecorded
ClaimVerified
ClaimRefuted
DirectionBlocked
ProblemSolved
WatchCreated
WatchTriggered
ProblemResumed
...
```

That final layer is what connects your **wire**, **at-rest**, and **journey** models.

The important architectural shift is:

[
\boxed{
\text{OWL tells you what the research world can contain.}
}
]

[
\boxed{
\text{The behavioral model tells you how that world is constructed over time.}
}
]

And `frame(4).owl` already contains most of the vocabulary needed for that behavioral model. What's missing is principally the **explicit transition relation**

[
T:
(State, Event/Command)
\rightarrow
State'
]

rather than another set of entities.

I would make that transition model the next formal layer of FRAME rather than trying to encode the journey back into OWL.
