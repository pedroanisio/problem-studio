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
* every certificate a checker emits;
* every canary battery a verifier passed;
* books and documents;
* images and other supporting material.

The objective is to preserve not merely the conclusion, but the **path that produced the conclusion**.

## Future Intent

It should also hold my plans for the future.

Plans should remain attached to their relevant context, so that when I return to something I can understand not only **what I intended to do**, but **why I intended to do it**.

## Clean-Slate Session Start

Every session begins from a **clean epistemic slate**.

The system may load prior claims, evidence, proof paths, refutations, supersessions, and plans, but it must not silently inherit their truth status as unquestionable fact.

At session start, relevant assertions are presented as something that may be:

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

### Review Must Be Bounded to Be Real

A ledger of one hundred claims cannot be individually disposed every morning; a review rule that demands it will be ignored, and ignored review is inherited dogma with extra steps.

"Relevant" is therefore mechanical, not rhetorical. The session-start review presents:

* every claim marked `critical`;
* every claim dirtied since the last session (its evidence, scope, or any supporting claim changed);
* every claim the session's declared task touches.

Everything else loads as `unreviewed` — and one rule keeps that honest:

```text
Use forces disposition.
```

No claim may serve as a premise in new work this session while `unreviewed`. Building on it promotes it to the review queue first. You may inherit the record without reviewing all of it; you may not *lean* on any part of it without reviewing that part.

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
* a machine-checkable certificate;
* a pinned external citation with a reading receipt.

Agent confidence does not count as evidence.

Model certainty, votes, reasoning traces, or consensus may help prioritize investigation, but they cannot promote a claim.

Truth status must be earned by evidence.

#### No claim without a falsifier

Every claim is admitted with an **operational falsifier**: a concrete description of what would show it false — an input, a recount, a witness, a measurement, a passage.

Requiring the field is syntactic and enforceable at admission. Whether the falsifier is *satisfiable* is not, in general, decidable — a vacuous falsifier can be as hard to expose as a theorem. So the discipline is layered:

* admission rejects a claim with no falsifier, or with a falsifier that merely restates the claim;
* vacuity checks run as lints, and the falsifier itself is a standing contest target;
* a falsifier shown to be vacuous demotes its claim to `open` with a `malformed_falsifier` flag until restated — whatever verification it carried was never testable.

An unfalsifiable claim is not a strong claim. It is a claim the sweep can never touch, which is the most dangerous kind of memory.

#### Evidence has strength

`proved` says a claim is supported. It does not say what kind of support, and the kinds do not travel equally:

```text
witnessed    a derivation checkable line by line
checked      a machine verification that reruns
measured     an observation of a specific environment
cited        a pinned external source, read and receipted
```

Rules:

* every piece of evidence carries a strength; a claim's strength is inherited through its support (see Division);
* strength never increases by repetition, restatement, or consensus;
* a `measured` claim must bind its environment into its scope — a timing, a reach, a resource ceiling is a fact *about a host and a budget*, and a sweep that forgets this will "refute" results that merely changed machines;
* a `cited` claim is proved **as cited**: proved relative to the source's authority, never silently equal in strength to a rerun. Downstream consumers declare the minimum strength they require.

#### Negative results need certificates

Rerunnability is asymmetric. A witness rechecks in milliseconds forever. A refutation by exhausted search reruns only at full original cost — and a refutation that ran near a resource ceiling may not be affordably rerunnable at all.

Therefore, wherever the checker can emit one, a machine-checkable certificate (an unsatisfiability proof, a covering log, an exhaustion trace) is part of admissible evidence for a negative result. A negative without a certificate is admissible but marked, and the sweep treats it as expensive: it is the first candidate for certificate backfill and the last to be trusted across environment changes.

#### Verifiers are claims too

A verifier is code, and code earns trust the way any claim does:

* two independent methods where feasible, sharing nothing, where disagreement **raises** rather than averages;
* canaries in both directions — accept known-good inputs, reject known-bad ones;
* fitted components are fitted against canaried truth, never against the target;
* a verifier without a canary battery is itself an `open` claim, and everything it "proves" inherits that.

#### Citations are read, or they are pointers

A pinned citation consists of: source identity, content hash, the passage relied upon, and a read event. A reference that was never opened is a pointer, not evidence, and it is recorded as unread until someone reads it. Recall of a source is not consultation of a source.

### 2. Division

Every difficulty should be divided into the smallest useful parts.

Claims must therefore be atomic.

A compound claim is decomposed into sub-claims connected through **justification sets**:

```text
C0 justified_by { C1, C2, C3 }
C0 justified_by { C4, C5 }
```

Within a set: AND. Across sets: OR.

A claim is proved when **at least one** of its justification sets is fully proved. This matters because real proof structure is disjunctive: a goal reachable by five routes is settled by any one of them, and a model that can only say "no stronger than the weakest dependency" would wrongly demand all five.

The weakest-link law holds *per set*:

```text
strength(S)     = min over members and evidence of S
strength(claim) = max over fully proved sets S of strength(S)
```

Where possible, parent status is derived from its justification sets rather than independently asserted.

### 3. Order

Reasoning must proceed from simpler propositions toward more complex ones.

The support structure must therefore be acyclic:

```text
no claim may support itself
through any chain of justification sets
```

Any edge that would introduce such a cycle must be rejected.

This is a structural rule, not merely a diagnostic one — and it is enforceable precisely because acyclicity is cheap to decide. (Not every desirable property is like this; falsifiability, above, is gated and linted rather than structurally guaranteed, because it cannot be decided in general. The discipline distinguishes what it can make unrepresentable from what it can only make reviewable.)

Circular reasoning should not merely be detected after the fact; it should be impossible to represent as a valid proof structure.

`proved` propagates only through verified, acyclic justification sets.

### 4. Enumeration

Review must be sufficiently complete that no unsupported conclusion survives through inertia — and sufficiently bounded that it actually runs.

Two mechanisms, not one:

**Change propagates immediately.** When evidence is voided, a scope is corrected, or a claim's status moves, everything reachable downstream through justification sets is marked dirty. Dirty claims are revalidated before reuse. This is the cheap, continuous half.

**Sweeps run under declared budgets.** Periodically the system revalidates broadly: rerunning verifiers, checking certificates, validating pinned evidence, traversing the graph, demoting what no longer holds. A sweep is ordered by criticality, runs under an explicit budget, and if the budget ends first it **records its frontier and resumes** — it never silently truncates and never reports partial coverage as full.

Certificates are what make sweeps affordable: checking a certificate is cheap where rerunning a search is not.

A claim that was once proved may therefore return to:

```text
open
```

This is normal.

`proved` is not a permanent historical badge. It means that the claim is supported by the currently valid evidence graph.

Conceptually:

```text
proved_now :=
    exists justification_set S such that
        admissible_evidence_exists(S)
        AND every verifier behind S passes (or its certificate checks)
        AND every member of S is proved_now
        AND no member of S is refuted
        AND no evidence behind S is voided
        AND scope(S) covers the current context

strength_now :=
    max over such S of strength(S)
```

## Contradiction Is an Event

Two proved claims that cannot both be true will happen. Honest sources conflict; scopes drift; the world changes between measurements. The failure is not the contradiction — it is a ledger that holds both sides indefinitely with nothing noticing.

```text
conflicts_with
```

is a first-class relation that any agent, lint, or reviewer may assert. Asserting it fires an event:

* both parties are quarantined — session disposition forced to `contested`, unusable as premises until resolved;
* resolution is usually **scope repair**: one side was true of its source, its time, or its environment, and is `superseded` in the wider context — refutation is reserved for claims false within their own stated scope;
* the resolution is recorded on both claims, so the conflict cannot silently recur.

Detection cannot be complete — contradiction is not decidable in general — so the system does what it can mechanically (claims sharing a subject key are compared at admission, at merge, and at sweep) and makes the rest cheap to report. A contradiction found late is a bug in attention; a contradiction held silently is a bug in the method.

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

### Scope Integrity for Negative Results

Exclusions are the claims most often quoted beyond their scope. "Nothing exists *in this family, under these symmetries, below this bound*" has a way of being remembered as "nothing exists."

Two rules:

* a negative claim states, in its own text, what it does **not** say;
* restatement, summary, or merge must never widen a scope. A restated claim with a wider scope is a *new* claim, entering as `open`, with its own falsifier.

### Conceptual Representation

```text
Claim
  proposition
  falsifier
  scope
  assumptions
  criticality
  valid_from
  valid_until?

JustificationSet
  claim_id
  members            # AND within; OR across sets of the same claim
  evidence

Evidence
  kind:
    witnessed
    checked
    measured
    cited
  source_or_verifier
  inputs
  hashes
  environment
  certificate?
  reading_receipt?   # for cited: content hash + passage + read event
  status:
    valid
    voided           # with audit note: what failed, when, discovered how
  produced_at

Assessment
  claim_id
  status:
    open
    proved
    refuted
    superseded
  strength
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

ConflictEvent
  claim_ids
  raised_by
  resolution?        # scope repair / supersession / refutation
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

Evidence has its own, smaller lifecycle:

```text
        [valid] ──────────────────> [voided]
                 harness failure,
                 corrupted run,
                 environment drift
```

Voiding evidence demotes its dependents to `open` — **never** to `refuted`. A bad harness does not make true mathematics false; it makes it unsupported. The audit note on the voided evidence preserves what failed, so the same harness cannot quietly re-enter service.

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

## Merging Maps

More than one person — or more than one session, or more than one agent — will escape the same maze. Their maps must combine without combining their mistakes.

Merge is **union by content**:

* nodes deduplicate by content hash, never by name;
* identifiers and claim numbering are reserved per source, with attribution preserved — a merged node records every run that produced it;
* merged claims arrive `unreviewed`; merge grants provenance, not acceptance;
* conflict checks run at merge, because two honest maps of the same territory is exactly where contradictions surface;
* the merged map supersedes its inputs and says so; the inputs are preserved.

A merge that silently rewrites history is a fork pretending to be a memory.

## No Ungated Layers

Every layer of the system is subject to the admission rule. All of it.

The temptation is always the same: a summary registry, a convenience index, a claims layer "that carries no evidence gate" because it only mirrors what the proof layer holds. That exemption is where confidence-as-evidence returns through the side door — a plausible, formally shaped assertion enters the ungated layer marked verified, and nothing downstream can tell it from the real thing.

If a lightweight layer must exist, its entries are **views** of gated claims, derived and disposable — never claims themselves.

## Structural Interpretation

The precepts map directly into machine rules:

```text
Evidence
    -> evidence admissibility
    -> falsifier required at admission; vacuity linted, contestable
    -> strength tiers: witnessed / checked / measured / cited
    -> certificates for negative results
    -> verifier canaries, both directions; disagreement raises
    -> reading receipts for citations
    -> evidence lifecycle: valid / voided (voiding demotes to open)

Division
    -> atomic claims
    -> justification sets: AND within, OR across
    -> weakest link per set; best set carries the claim

Order
    -> acyclic support
    -> topological verification
    -> structural prohibition of circular reasoning
    -> (structure guarantees what is decidable; lints review what is not)

Enumeration
    -> dirty propagation on every change
    -> sweeps tiered by criticality, under declared budgets
    -> resumable frontiers; partial coverage is never reported as full
    -> automatic demotion

Contradiction
    -> conflicts_with as a first-class event
    -> quarantine both parties; resolve by scope repair before refutation

Methodic Doubt
    -> no inherited unquestionable premises
    -> every assertion remains contestable
    -> prior truth status and current acceptance are separate dimensions
    -> use forces disposition
    -> no ungated layers
```

## General Purpose

Given a case to study, a mathematical problem to solve, a puzzle, an investigation, or an engineering problem, the system should provide a persistent representation of the entire reasoning process.

It becomes simultaneously:

**map + memory + evidence + history + context + plan + proof ledger**

The map remembers not only where we arrived, but:

* which paths we explored;
* which paths failed, and the certificate that says so;
* which assumptions supported each route;
* which evidence established each conclusion, and how strongly;
* which conclusions later became invalid, and which merely became out of scope;
* which prior conclusions the current session accepts;
* which ones it contests;
* which ones contradict each other, and how that was resolved;
* what remains unresolved;
* what should be attempted next.

Its purpose is to make complex reasoning **cumulative, inspectable, rerunnable, contestable, and non-circular**.

The system preserves memory without preserving dogma.

---

## Revision Record

This document supersedes its first version. The first version is preserved, was never refuted, and remains true of the system it described; the changes below are supersessions driven by use, which is the discipline applied to itself.

```text
added    falsifier admission: syntactic gate + vacuity lint
         (a deployed registry admitted a verified claim whose
          falsifier was logically unsatisfiable; no sweep could
          ever have touched it)

added    justification sets (AND/OR): v1's depends_on could not
         express a goal settled by any one of several routes

added    evidence strength tiers; cited-as-proved flattening removed;
         measured claims must bind their environment

added    certificates for negative results: rerunnability is
         asymmetric, and uncertified refutations near resource
         ceilings are not affordably rerunnable

added    contradiction as a first-class event with quarantine and
         scope-repair-first resolution (two honestly sourced,
         jointly inconsistent proved claims co-resided undetected)

added    verifier validation (dual methods, bidirectional canaries),
         evidence lifecycle (valid/voided), reading receipts,
         scope integrity for negatives, merge semantics,
         no-ungated-layers, use-forces-disposition, bounded review
         and budgeted resumable sweeps

kept     v1's demotion rule unchanged: failing evidence returns a
         claim to open, never to refuted — review confirmed v1 had
         this right, and a proposed "stronger" invalidation event
         was itself retracted on second pass

rejected structural prohibition of unfalsifiable claims: acyclicity
         is decidable, falsifiability is not; the discipline gates
         and lints what it cannot make unrepresentable
```