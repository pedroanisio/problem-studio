# A Map Through the Maze

This exists so that we don't get trapped in circles or unnecessary complexity.

It should act like a **map drawn while we are trying to escape from a maze**.

The map does not have to exist beforehand. It emerges as we move through the problem, recording where we have been, what we tried, what we discovered, and which conclusions remain valid.

## Persistent Memory

It must act as a **disciplined bookkeeper**.

Like the memory system in *Memento*, it should remind me:

* what I did;
* what I observed;
* what is known to be true;
* what has been shown to be false;
* what remains uncertain.

This requires disciplined note-taking rather than relying on memory or reconstructing the past afterward.

## Preserve Everything That Matters

The system should retain the artifacts produced or consulted during the process:

* every source;
* every piece of code;
* every log;
* every execution;
* books and documents;
* images and other supporting material.

The objective is to preserve not merely the conclusion, but the **path that produced the conclusion**.

## Future Intent

It should also hold my plans for the future.

Plans should remain attached to their relevant context, so that when I return to something I can understand not only **what I intended to do**, but **why I intended to do it**.

## Clean-Slate Session Start

Every session begins from a **clean epistemic slate**.

The system may load prior claims, evidence, proof paths, refutations, supersessions, and plans, but it must not silently inherit their truth status as unquestionable fact.

At session start, every relevant assertion is presented as something that may be:

```text
accepted
contested
reopened
```

Acceptance does not mean "believed because it was believed before." It means that the current session accepts the existing evidence and proof path without reopening it.

Contestation explicitly reopens the assertion for examination.

The distinction is important:

```text
historical status != current-session acceptance
```

A claim may have been `proved` in a prior session while still being contestable in the current one.

The system therefore separates:

```text
epistemic_status
```

from:

```text
session_disposition
```

For example:

```text
Claim:
  epistemic_status: proved
  session_disposition: unreviewed
```

After the session-start review:

```text
Claim:
  epistemic_status: proved
  session_disposition: accepted
```

or:

```text
Claim:
  epistemic_status: proved
  session_disposition: contested
```

A contested claim does not immediately become false.

Instead, it becomes an active point of investigation.

If contestation reveals that its verifier no longer passes, its evidence is invalid, its scope was incorrect, or one of its dependencies is no longer supported, then its epistemic status is recomputed.

This ensures that continuity of memory does not become continuity of assumption.

Each session inherits the **record**, not unquestioned truth.

## Admission Rule for Claims

The epistemic model follows a Cartesian discipline inspired by the four precepts in *Discourse on the Method*.

### 1. Evidence

Accept nothing as true unless it is clearly established.

Doubt is the default. Every new claim enters the system as:

```text
open
```

A claim may be promoted to:

```text
proved
refuted
```

only through admissible evidence.

For machine purposes, "clear and distinct" evidence means one of:

* a rerunnable verifier;
* the verifier's code and environment;
* pinned inputs and hashes;
* a pinned external citation with provenance.

Agent confidence does not count as evidence.

Model certainty, votes, reasoning traces, or consensus may help prioritize investigation, but they cannot promote a claim.

Truth status must be earned by evidence.

### 2. Division

Every difficulty should be divided into the smallest useful parts.

Claims must therefore be atomic.

A compound claim is decomposed into sub-claims connected through:

```text
depends_on
```

For example:

```text
C0 depends_on C1
C0 depends_on C2
C0 depends_on C3
```

A compound claim can never be considered more strongly established than its weakest required dependency.

Where possible, parent status should be derived from its dependencies rather than independently asserted.

### 3. Order

Reasoning must proceed from simpler propositions toward more complex ones.

The claim dependency graph must therefore be a DAG.

```text
Directed Acyclic Graph
```

If:

```text
A depends_on B
```

then no dependency path may eventually lead from `B` back to `A`.

Any edge that would introduce such a cycle must be rejected.

This is a structural rule, not merely a diagnostic one.

Circular reasoning should not merely be detected after the fact; it should be impossible to represent as a valid proof structure.

`proved` propagates only through verified, acyclic dependency paths.

### 4. Enumeration

Review must be sufficiently complete that no unsupported conclusion survives through inertia.

The system periodically performs a full sweep.

The sweep:

* reruns every available verifier;
* validates pinned evidence;
* traverses the dependency DAG;
* reevaluates claim status;
* detects refuted or superseded dependencies;
* demotes downstream claims whose justification is no longer valid.

A claim that was once proved may therefore return to:

```text
open
```

This is normal.

`proved` is not a permanent historical badge. It means that the claim is supported by the currently valid evidence graph.

Conceptually:

```text
proved_now :=
    admissible_evidence_exists
    AND verifier_passes
    AND required_dependencies_are_proved
    AND no required_dependency_is_refuted
    AND no required_dependency_is_invalid_for_the_current_context
```

## Session-Level Cartesian Doubt

The clean-slate rule adds a second layer to the Cartesian model.

There are now two independent questions:

```text
Is this claim supported by the evidence graph?
```

and:

```text
Does this session accept that support without reopening it?
```

This produces four useful cases:

```text
proved + accepted
    -> usable as an established premise

proved + contested
    -> previously established, but reopened for examination

open + accepted
    -> accepted only as a working assumption, never as proved truth

refuted + contested
    -> prior refutation itself is being challenged
```

This distinction allows even a refutation to be contested.

Nothing in the ledger is sacred.

What persists is provenance.

## Context and Supersession

`superseded` is distinct from `refuted`.

A refuted claim is shown to be false within its stated scope.

A superseded claim may have been valid under an earlier:

* software version;
* dataset;
* environment;
* assumption set;
* time interval;
* external state.

For example:

```text
"Function F returns 42 for input X."
```

may be proved for commit:

```text
abc123
```

and later superseded by:

```text
def456
```

without the original claim ever having been false about `abc123`.

Claims and evidence should therefore preserve their context.

A conceptual representation is:

```text
Claim
  proposition
  scope
  assumptions
  valid_from
  valid_until?

Evidence
  source_or_verifier
  inputs
  hashes
  environment
  produced_at

Assessment
  claim_id
  status:
    open
    proved
    refuted
    superseded
  derived_from
  assessed_at

SessionAssessment
  session_id
  claim_id
  disposition:
    unreviewed
    accepted
    contested
  rationale?
```

## Epistemic Lifecycle

The ordinary lifecycle of a claim is:

```text
                    evidence succeeds
            ┌──────────────────────────┐
            │                          ▼
         [open] ───────────────────> [proved]
            ▲                          │
            │ evidence or dependency   │
            │ stops supporting claim   │
            └──────────────────────────┘

         [open] ───────────────────> [refuted]
                    contrary evidence

        [proved] ──────────────────> [superseded]
                    context replaced
```

Session acceptance exists orthogonally to this lifecycle:

```text
                   session start
                        │
                        ▼
                   [unreviewed]
                    /       \
                   /         \
                  ▼           ▼
             [accepted]   [contested]
                              │
                              ▼
                       re-evaluate claim
```

No transition should occur merely because an agent believes that it should.

## Structural Interpretation

The four Cartesian precepts map directly into machine rules:

```text
Evidence
    -> evidence admissibility

Division
    -> atomic claims
    -> dependency decomposition

Order
    -> DAG
    -> topological verification
    -> structural prohibition of circular reasoning

Enumeration
    -> exhaustive revalidation
    -> automatic demotion
```

The clean-slate session rule adds:

```text
Methodic Doubt
    -> no inherited unquestionable premises
    -> every assertion remains contestable
    -> prior truth status and current acceptance are separate dimensions
```

Together, these rules transform the system from a passive knowledge repository into a **continuously recomputed proof ledger**.

## General Purpose

Given a case to study, a mathematical problem to solve, a puzzle, an investigation, or an engineering problem, the system should provide a persistent representation of the entire reasoning process.

It becomes simultaneously:

**map + memory + evidence + history + context + plan + proof ledger**

The map remembers not only where we arrived, but:

* which paths we explored;
* which paths failed;
* which assumptions supported each route;
* which evidence established each conclusion;
* which conclusions later became invalid;
* which prior conclusions the current session accepts;
* which ones it contests;
* what remains unresolved;
* what should be attempted next.

Its purpose is to make complex reasoning **cumulative, inspectable, rerunnable, contestable, and non-circular**.

The system preserves memory without preserving dogma.
