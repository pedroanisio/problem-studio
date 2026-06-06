
# TRAIL — Trial Record & Insight Language

## 1. Purpose

TRAIL is a controlled phraseology for recording HOW an agent
(human or AI) attempted to solve a problem, what was tried,
what failed, what was learned, and what remains viable.

**EPCL** answers: *Where are we?* (epistemic state of problem and claims)
**TRAIL** answers: *How did we get here?* (procedural history of attempts)

Together they form a complete record: state + history.

**Primary uses:**
1. **Post-mortem** — After a failed or partial attempt, understand
   what happened and why.
2. **Resumption** — A new agent (or the same agent in a new session)
   picks up where the last attempt left off, without repeating
   failed strategies or losing partial progress.
3. **Comparison** — Multiple agents attack the same problem; their
   TRAIL records can be compared to identify which strategies
   were productive and which were not.

**Design principle:** Inherited from EPCL — every term has exactly
ONE meaning. Additionally: every recorded outcome must distinguish
between properties of the STRATEGY and properties of the EXECUTION.
A good strategy badly executed looks identical to a bad strategy
unless this distinction is enforced.

**Modeled on:** ICAO Annex 13 (Aircraft Accident and Incident
Investigation), where structured investigation records ensure that
causal factors are identified, distinguished from contributing
factors, and communicated unambiguously to prevent recurrence.

**Compatibility:** TRAIL references EPCL terms (epistemic statuses,
evidence types, verdicts, clauses) but does not redefine them.
A TRAIL record is always anchored to an EPCL assertion. TRAIL
does not replace EPCL Phase 2 (Decomposition) — it records what
happened when the decomposition was EXECUTED, not what the plan was.

---

## 2. Core Axioms

These axioms are NON-NEGOTIABLE. Violating them invalidates output.

```
AX-T1  FAILURE ≠ WASTE
       Every failed attempt produces information.
       A trial record with outcome FAILED must contain
       at least one INSIGHT or one EXCLUSION.

AX-T2  ABANDONED ≠ IMPOSSIBLE
       Stopping work on a strategy does not entail that
       the strategy cannot work. (Mirrors EPCL AX-1.)

AX-T3  PARTIAL ≠ WRONG
       Incomplete progress is not negative evidence.
       A trial that produced intermediate results before
       failing has outcome PARTIAL, not FAILED.

AX-T4  STRATEGY ≠ EXECUTION
       A correct strategy with a flawed execution is
       distinct from a flawed strategy. The failure mode
       must classify which was at fault. Conflating them
       causes agents to abandon viable strategies.

AX-T5  REPETITION_IS_WASTE
       Attempting a strategy that is ISOMORPHIC to a
       previously FAILED or EXCLUDED strategy, without
       new information that changes the analysis, is an
       anti-pattern. TRAIL records exist to prevent this.

AX-T6  HISTORY_IS_IMMUTABLE
       Trial records may be APPENDED but never EDITED.
       If a previous assessment was wrong, the correction
       is a NEW trial entry that references and supersedes
       the old one, preserving the audit trail.

AX-T7  INSIGHT_REQUIRES_GROUNDING
       An insight must be traceable to a specific trial
       and a specific observation within that trial.
       "I have a feeling this won't work" is not an insight.
       (Mirrors EPCL AX-6.)
```

---

## 3. Trial Record Structure

A TRAIL record consists of an ordered sequence of TRIAL entries,
each representing one attempt or sub-attempt at solving the problem
(or a component of it).

### 3.1 Trial Entry

```
TRIAL {
  id:              <string>        — unique identifier (T-001, T-002, ...)
  parent:          <string|null>   — parent trial ID if this is a sub-attempt
  timestamp:       <ISO 8601>      — when this trial was executed
  agent:           <string>        — who/what executed this trial
  targets:         [<clause_id>]   — which EPCL clauses this trial aimed to resolve
  strategy:        STRATEGY block  — what approach was taken (§4)
  execution:       EXECUTION block — what actually happened (§5)
  outcome:         <outcome_code>  — result classification (§6)
  failure_mode:    <fm_code|null>  — why it failed, if applicable (§7)
  insights:        [INSIGHT block] — what was learned (§8)
  residue:         RESIDUE block   — what useful artifacts remain (§9)
  supersedes:      <string|null>   — ID of a previous trial this corrects
  blocked_by:      [<string>]      — IDs of trials whose results block this approach
}
```

### 3.2 Ordering Rules

```
RULE T-1: Trials are ordered by timestamp. This order is immutable.
RULE T-2: A child trial (with parent) must have timestamp ≥ parent's timestamp.
RULE T-3: A trial that supersedes another must have a later timestamp.
RULE T-4: blocked_by references must point to trials with outcome
          FAILED or EXCLUDED, never OPEN or UNTRIED.
```

---

## 4. Strategy Terms

A strategy describes WHAT approach was taken, independent of execution quality.

### 4.1 Strategy Block

```
STRATEGY {
  type:            <strategy_type>    — classification (§4.2)
  description:     <string>           — human-readable summary
  formal:          <string|null>      — formal specification if applicable
  basis:           <basis_code>       — why this strategy was chosen (§4.3)
  prerequisites:   [<string>]         — what must be true for this strategy to work
  novelty:         <novelty_code>     — relationship to prior trials (§4.4)
}
```

### 4.2 Strategy Types

| Type | Code | Definition |
|------|------|------------|
| **DIRECT_CONSTRUCTION** | `ST:CON` | Build the solution object explicitly |
| **REDUCTION** | `ST:RED` | Reduce to a known-solvable problem |
| **DECOMPOSITION** | `ST:DEC` | Break into subproblems, solve each |
| **SEARCH** | `ST:SEA` | Enumerate or search a solution space |
| **PROBABILISTIC** | `ST:PRB` | Use randomized methods to find/prove existence |
| **ALGEBRAIC** | `ST:ALG` | Apply algebraic structure or theory |
| **OBSTRUCTION** | `ST:OBS` | Attempt to prove impossibility |
| **BOUND** | `ST:BND` | Establish bounds that constrain the answer |
| **ANALOGY** | `ST:ANA` | Adapt a known solution from a related problem |
| **DELEGATION** | `ST:DEL` | Route to an external tool, oracle, or agent |
| **VERIFICATION** | `ST:VER` | Check or verify a candidate solution |

### 4.3 Strategy Basis

Why was this strategy chosen?

| Basis | Code | Definition |
|-------|------|------------|
| **TEXTBOOK** | `SB:TXT` | Standard approach for this problem class |
| **LITERATURE** | `SB:LIT` | Suggested by a specific reference |
| **DERIVED** | `SB:DRV` | Follows logically from boundary analysis |
| **HEURISTIC** | `SB:HEU` | Pattern recognition or intuition |
| **ELIMINATION** | `SB:ELM` | Other strategies excluded; this remains |
| **CONTINUATION** | `SB:CNT` | Builds on partial results from a prior trial |
| **EXTERNAL** | `SB:EXT` | Suggested by another agent or user |

### 4.4 Novelty Classification

Relationship to prior trials in the same TRAIL record:

| Novelty | Code | Definition | Rule |
|---------|------|------------|------|
| **NOVEL** | `NV:NEW` | No prior trial used this strategy | Always valid |
| **VARIANT** | `NV:VAR` | Modifies a prior trial's strategy | Must cite parent and state what changed |
| **RETRY** | `NV:RTY` | Same strategy, new execution | Must cite prior trial and justify retry (AX-T5) |
| **ISOMORPHIC** | `NV:ISO` | Equivalent to a prior trial under relabeling | BLOCKED by AX-T5 unless new information cited |

```
RULE NV-1: NV:RTY requires a justification field explaining what
           new information or execution change warrants retrying.
RULE NV-2: NV:ISO is always flagged as a WARNING. If the agent
           proceeds anyway, the justification must explain why
           the isomorphism does not apply.
RULE NV-3: NV:VAR must specify the diff — what is structurally
           different from the parent strategy.
```

---

## 5. Execution Terms

Execution describes WHAT ACTUALLY HAPPENED when the strategy was
applied. This is where AX-T4 (strategy ≠ execution) is enforced.

### 5.1 Execution Block

```
EXECUTION {
  steps_completed:  <integer>       — how many decomposition steps were executed
  steps_total:      <integer|null>  — total planned steps (null if unknown)
  wall_time:        <duration|null> — time spent (if measurable)
  resources_used:   <string|null>   — computational resources, tools invoked
  trace:            [STEP block]    — ordered record of what happened
  halted_at:        <string|null>   — description of where execution stopped
  halted_reason:    <halt_code>     — why execution stopped (§5.2)
}
```

### 5.2 Halt Reasons

| Reason | Code | Definition |
|--------|------|------------|
| **COMPLETED** | `HR:CMP` | Execution finished normally |
| **CONTRADICTION** | `HR:CTR` | Encountered a logical contradiction |
| **COMPLEXITY** | `HR:CPX` | Problem exceeded computational budget |
| **DEPENDENCY** | `HR:DEP` | Blocked by an unresolved sub-problem |
| **ERROR** | `HR:ERR` | Execution error (bug, overflow, etc.) |
| **INFEASIBLE** | `HR:INF` | Strategy's prerequisites found to be false mid-execution |
| **ABANDONED** | `HR:ABN` | Agent chose to stop (must state reason) |
| **EXTERNAL** | `HR:EXT` | Stopped by external constraint (timeout, user interrupt) |

### 5.3 Step Block (within trace)

```
STEP {
  index:        <integer>
  action:       <string>           — what was done
  input:        <string|null>      — what it operated on
  output:       <string|null>      — what it produced
  status:       EPCL status code   — epistemic status of the output (VRF, RCL, etc.)
  evidence:     EPCL evidence code — evidence type for the output
  note:         <string|null>      — observations during this step
}
```

---

## 6. Outcome Terms

The outcome classifies what the trial produced.
Mutually exclusive — exactly one applies.

| Outcome | Code | Definition | Required |
|---------|------|------------|----------|
| **SOLVED** | `TO:SOL` | Solution constructed and verified | EPCL verdict V:SOL on targeted clauses |
| **PARTIAL** | `TO:PAR` | Progress made but not complete | RESIDUE block with intermediate results |
| **FAILED** | `TO:FAL` | Strategy did not produce progress toward targeted clauses | FAILURE_MODE + ≥1 INSIGHT (AX-T1) |
| **EXCLUDED** | `TO:EXC` | Strategy proved inapplicable to this problem | Proof or strong evidence of inapplicability |
| **DEFERRED** | `TO:DEF` | Viable but not pursued (resource/priority decision) | Reason for deferral |
| **SUPERSEDED** | `TO:SUP` | Replaced by a better trial before completion | Reference to superseding trial |

### 6.1 Outcome Rules

```
RULE TO-1: TO:SOL requires that ALL targeted clauses reach CS:SAT.
           Partial clause resolution is TO:PAR.
RULE TO-2: TO:FAL requires at least one INSIGHT or EXCLUSION (AX-T1).
           "It didn't work" alone is not a valid failure record.
RULE TO-3: TO:EXC requires evidence strength ≥ Medium (E:PRF, E:CMP,
           E:ENM, E:REF, E:DRV). A hunch that something won't work
           is TO:DEF, not TO:EXC.
RULE TO-4: TO:PAR must specify exactly what was achieved and what remains.
RULE TO-5: TO:DEF preserves the strategy as VIABLE on the frontier (§10).
```

---

## 7. Failure Mode Terms

When outcome is TO:FAL, the failure mode classifies WHY.
This is where AX-T4 (strategy ≠ execution) is critical.

### 7.1 Failure Mode Vocabulary

| Mode | Code | Fault | Definition |
|------|------|-------|------------|
| **STRATEGY_UNSOUND** | `FM:SUN` | Strategy | The approach is logically flawed for this problem |
| **STRATEGY_INCOMPLETE** | `FM:SIN` | Strategy | The approach covers some but not all cases |
| **PREREQUISITE_FALSE** | `FM:PRE` | Strategy | A required precondition of the strategy does not hold |
| **EXECUTION_ERROR** | `FM:EXE` | Execution | Correct strategy, flawed execution (bug, miscalculation) |
| **EXECUTION_INCOMPLETE** | `FM:EXI` | Execution | Correct strategy, execution ran out of resources |
| **COMPLEXITY_BARRIER** | `FM:CPX` | Neither | Strategy is sound but computationally intractable |
| **KNOWLEDGE_GAP** | `FM:KNG` | Neither | Strategy requires information the agent does not have |
| **UNDETERMINED** | `FM:UND` | Unknown | Cannot classify the failure — honest uncertainty |

### 7.2 Failure Mode Rules

```
RULE FM-1: FM:SUN permanently EXCLUDES the strategy (but not variants).
           The strategy is marked DEAD on the frontier.
RULE FM-2: FM:EXE does NOT exclude the strategy. A retry (NV:RTY)
           is valid if the execution error is identified and correctable.
RULE FM-3: FM:EXI does NOT exclude the strategy. It may succeed with
           more resources.
RULE FM-4: FM:CPX excludes the strategy for the CURRENT agent/resources
           but not universally. A more powerful agent may succeed.
RULE FM-5: FM:UND is always valid and always honest. It is never an
           error to say "I don't know why this failed."
RULE FM-6: The FAULT column (Strategy / Execution / Neither / Unknown)
           must be recorded. This is the core of AX-T4.
```

### 7.3 Failure Attribution Decision Tree

```
START: Trial outcome is TO:FAL
  │
  ├─ Was the strategy logically sound for this problem?
  │   ├─ NO  → FM:SUN (strategy is unsound)
  │   ├─ YES → Continue
  │   └─ UNKNOWN → FM:UND
  │
  ├─ Were the strategy's prerequisites satisfied?
  │   ├─ NO  → FM:PRE (prerequisite false)
  │   └─ YES → Continue
  │
  ├─ Did the execution follow the strategy correctly?
  │   ├─ NO  → FM:EXE (execution error)
  │   └─ YES → Continue
  │
  ├─ Did the execution complete?
  │   ├─ NO  → Was it a resource limit?
  │   │        ├─ YES → FM:CPX or FM:EXI
  │   │        └─ NO  → FM:KNG or FM:UND
  │   └─ YES → Continue
  │
  └─ Execution completed correctly but result is wrong?
      └─ FM:SIN (strategy incomplete) or FM:SUN (strategy unsound)
```

---

## 8. Insight Terms

Insights are the informational yield of a trial. Per AX-T1,
every failed trial must produce at least one.

### 8.1 Insight Block

```
INSIGHT {
  id:          <string>              — unique identifier (I-001, I-002, ...)
  trial:       <string>              — which trial produced this insight
  type:        <insight_type>        — classification (§8.2)
  statement:   <string>              — the insight, precisely stated
  scope:       <scope_code>          — how broadly it applies (§8.3)
  confidence:  <EPCL evidence code>  — evidence strength for this insight
  actionable:  <boolean>             — does this insight change the frontier?
}
```

### 8.2 Insight Types

| Type | Code | Definition | Example |
|------|------|------------|---------|
| **EXCLUSION** | `IN:EXC` | A strategy or strategy class is ruled out | "Greedy construction fails because coverage conflicts are unavoidable at step k" |
| **CONSTRAINT** | `IN:CST` | A new constraint on valid solutions is discovered | "Any valid S must contain block B₀ (forced by the r-subset {1,2,3,4,5,6})" |
| **REDUCTION** | `IN:RED` | The problem is shown equivalent to another | "Constructing S(6,7,17) reduces to a specific hypergraph coloring problem" |
| **BOUND** | `IN:BND` | A bound on the solution or search space is established | "\|S\| must equal exactly 1768 blocks (from divisibility)" |
| **STRUCTURAL** | `IN:STR` | A structural property of the problem is revealed | "The automorphism group of any S(6,7,17) must have order dividing 17!" |
| **TOOL** | `IN:TOL` | A useful technique or tool is identified | "SAT encoding is feasible for v ≤ 20 with symmetry breaking" |
| **NEGATIVE** | `IN:NEG` | A plausible-seeming approach is shown unproductive | "Random block selection has expected coverage collision rate > 99.9% at this density" |
| **BRIDGE** | `IN:BRG` | A connection to a different field or problem is found | "The problem has a reformulation as a linear program over the block hypergraph" |

### 8.3 Insight Scope

| Scope | Code | Definition |
|-------|------|------------|
| **LOCAL** | `IS:LOC` | Applies only to the specific parameters attempted |
| **FAMILY** | `IS:FAM` | Applies to a parametric family (e.g., all S(6,7,v)) |
| **UNIVERSAL** | `IS:UNI` | Applies to the entire problem as stated |
| **TRANSFERABLE** | `IS:TRN` | Applies beyond this problem to related problems |

---

## 9. Residue Terms

Residue is what a trial leaves behind that has value for future attempts.
This is the key mechanism for preventing wasted work across sessions.

### 9.1 Residue Block

```
RESIDUE {
  artifacts:     [ARTIFACT block]   — concrete objects produced
  state:         <string|null>      — description of partial solution state
  reusable:      <boolean>          — can future trials build on this?
  reuse_conditions: <string|null>   — under what conditions residue is valid
}
```

### 9.2 Artifact Block

```
ARTIFACT {
  id:          <string>
  type:        <artifact_type>     — classification (§9.3)
  description: <string>
  location:    <string|null>       — where the artifact is stored
  verified:    <boolean>           — has the artifact been checked for correctness?
}
```

### 9.3 Artifact Types

| Type | Code | Definition |
|------|------|------------|
| **PARTIAL_SOLUTION** | `AR:PSL` | An incomplete solution object |
| **COMPUTATION** | `AR:CMP` | Computed values, tables, enumerations |
| **PROOF_FRAGMENT** | `AR:PRF` | A partial proof or lemma |
| **CODE** | `AR:COD` | Executable code (solver, generator, verifier) |
| **REDUCTION** | `AR:RED` | A problem transformation or encoding |
| **DATA** | `AR:DAT` | Raw data (search results, parameter scans) |
| **FORMULA** | `AR:FRM` | A derived formula or recurrence |

---

## 10. Frontier

The frontier is the DERIVED state of what remains viable after all
trials. It is not authored — it is COMPUTED from the trial history.

### 10.1 Frontier Entry

```
FRONTIER_ENTRY {
  strategy:     <string>           — strategy description
  status:       <frontier_status>  — viability (§10.2)
  basis:        [<trial_id>]       — which trials inform this status
  priority:     <integer|null>     — suggested priority (1 = highest)
  note:         <string|null>      — why this priority
}
```

### 10.2 Frontier Status

| Status | Code | Definition | Source |
|--------|------|------------|--------|
| **UNTRIED** | `FR:UNT` | Not yet attempted | Default for strategies not in any trial |
| **VIABLE** | `FR:VIA` | Attempted with TO:PAR or TO:DEF; remains plausible | Trial with partial progress or deferral |
| **PROMISING** | `FR:PRM` | Attempted with TO:PAR and yielded useful residue | Trial with reusable artifacts |
| **DEAD** | `FR:DED` | Excluded by FM:SUN or TO:EXC | Trial with strategy-level failure |
| **BLOCKED** | `FR:BLK` | Viable but depends on an unresolved sub-problem | Trial with FM:DEP or FM:KNG |
| **RETRY** | `FR:RTY` | Previously failed due to FM:EXE; execution fix identified | Trial with execution-level failure |

### 10.3 Frontier Rules

```
RULE FR-1: The frontier is DERIVED, never authored directly.
           Each entry must trace to specific trials.
RULE FR-2: FR:DED is permanent. A strategy marked dead cannot be
           revived without NEW evidence that the exclusion was wrong
           (a new trial with supersedes pointing to the excluding trial).
RULE FR-3: FR:PRM entries should be prioritized over FR:UNT entries
           by default, since they have partial progress to build on.
RULE FR-4: The frontier must be recomputed after each new trial.
RULE FR-5: A resuming agent MUST read the frontier before choosing
           a strategy. Choosing FR:DED without justification is AX-T5.
```

---

## 11. Anti-Patterns

| Anti-Pattern | Code | What Happens | Correct Alternative |
|---|---|---|---|
| Retrying an identical strategy with no new information | `TP-1` | Wasted computation (AX-T5) | Check frontier; choose FR:UNT or FR:VIA |
| Recording failure with no insight | `TP-2` | Information loss (AX-T1) | At minimum: record failure mode + one exclusion or constraint |
| Blaming the strategy for an execution error | `TP-3` | Premature exclusion (AX-T4) | Classify failure mode correctly; FM:EXE preserves strategy viability |
| Blaming execution for a strategy flaw | `TP-4` | Wasted retries (AX-T4) | Classify failure mode correctly; FM:SUN prevents futile retries |
| "It didn't work" as a complete record | `TP-5` | No actionable information | Specify: what was tried, where it stopped, why, what was learned |
| Editing a previous trial record | `TP-6` | Audit trail destroyed (AX-T6) | Add a new trial with supersedes reference |
| Stating insight without grounding | `TP-7` | Unverifiable claim (AX-T7) | Trace insight to specific trial step and observation |
| Abandoning a strategy after one execution error | `TP-8` | Premature abandonment | Check: is FM:EXE? If so, strategy is still FR:RTY |
| Ignoring residue from partial trials | `TP-9` | Wasted partial progress | Check all TO:PAR trials for reusable artifacts before starting fresh |
| Starting from scratch when a frontier exists | `TP-10` | Session amnesia | Read frontier first (FR-5); build on existing knowledge |

---

## 12. TRAIL Output Format

### 12.1 Minimal Record (single failed attempt)

```
TRAIL RECORD for EPCL Assertion: [assertion_id]
Agent: [agent_id]
Date: [date]

TRIAL T-001
  Strategy: ST:CON | "Greedy block selection for S(6,7,17)"
  Basis: SB:TXT | Novelty: NV:NEW
  Targets: [CL:POST-1, CL:POST-2]
  Execution: 3/? steps | Halted: HR:CTR
    Step 1: Generated candidate blocks containing {1,2,3,4,5,6} [VRF, E:CMP]
    Step 2: Selected block {1,2,3,4,5,6,7}, checked coverage [VRF, E:CMP]
    Step 3: Coverage conflict at r-subset {1,2,3,4,5,7} — already covered
            by forced implication of block 1. [VRF, E:CMP]
  Outcome: TO:FAL
  Failure Mode: FM:SIN (strategy covers first block but creates
    forced conflicts in subsequent blocks)
  Insights:
    I-001 [IN:CST, IS:LOC, E:CMP] "For S(6,7,17), selecting any
      single block forces coverage of C(7,6)=7 six-subsets,
      creating constraints on all blocks sharing 6+ elements."
    I-002 [IN:NEG, IS:FAM, E:DRV] "Greedy sequential construction
      is unlikely to work for S(6,k,v) because the constraint
      propagation from each block is too dense."
  Residue: AR:CMP | Computed: C(17,6) = 12376 total 6-subsets
    to cover, |S| must be exactly 1768 blocks.

FRONTIER:
  FR:DED  | Greedy sequential construction [T-001, FM:SIN]
  FR:UNT  | SAT/CSP encoding
  FR:UNT  | Algebraic construction via group actions
  FR:UNT  | Probabilistic (Keevash-style local modification)
  FR:UNT  | Obstruction proof (show S(6,7,17) cannot exist)
```

### 12.2 Multi-Trial Record (resumption scenario)

```
TRAIL RECORD for EPCL Assertion: [assertion_id]
Trials: 3
Last updated: [date]

TRIAL T-001  [Agent: model-A, 2026-02-24]
  ... (as above) ...
  Outcome: TO:FAL | FM:SIN

TRIAL T-002  [Agent: model-B, 2026-02-25]
  Strategy: ST:SEA | "SAT encoding for S(6,7,17)"
  Basis: SB:ELM (greedy excluded by T-001) | Novelty: NV:NEW
  Targets: [CL:POST-1, CL:POST-2]
  Execution: 2/4 steps | Halted: HR:CPX
    Step 1: Encoded as SAT: 1768 block variables, coverage
      clauses for all 12376 six-subsets [VRF, E:CMP]
    Step 2: Solver timeout after 3600s on ~10^6 clauses [VRF, E:CMP]
  Outcome: TO:PAR
  Failure Mode: FM:CPX
  Insights:
    I-003 [IN:TOL, IS:LOC, E:CMP] "SAT encoding is feasible to
      construct but solving requires symmetry breaking.
      Without it, search space is intractable."
    I-004 [IN:BND, IS:LOC, E:CMP] "Encoding size: ~10^6 clauses,
      ~1768 variables. Within modern solver capacity IF
      symmetry breaking reduces effective search space."
  Residue:
    AR:COD | SAT encoder script (verified, reusable)
    AR:RED | CNF file for S(6,7,17) without symmetry breaking

TRIAL T-003  [Agent: model-B, 2026-02-25]
  Strategy: ST:SEA | "SAT encoding with automorphism group symmetry breaking"
  Basis: SB:CNT (builds on T-002 residue) | Novelty: NV:VAR (parent: T-002)
  Diff from T-002: "Added symmetry breaking via assumed Z/17Z action
    on point set, reducing variable count."
  Targets: [CL:POST-1, CL:POST-2]
  Execution: 3/4 steps | Halted: HR:INF
    Step 1: Assumed cyclic automorphism group Z/17Z [RCL, E:HEU]
    Step 2: Reduced to 104 orbit representatives [VRF, E:CMP]
    Step 3: Z/17Z action on 7-subsets of [17] does not partition
      blocks into equal orbits — 17 does not divide C(17,7).
      Prerequisite of equal-orbit symmetry breaking is FALSE.
      [VRF, E:CMP: C(17,7) = 19448, 19448/17 = 1144, but
      orbit sizes are unequal due to fixed-point structure]
  Outcome: TO:PAR
  Failure Mode: FM:PRE (Z/17Z equal-orbit assumption is false)
  Insights:
    I-005 [IN:CST, IS:LOC, E:CMP] "Z/17Z does not act with equal
      orbits on 7-subsets of [17]. Symmetry breaking for S(6,7,17)
      requires a different group or approach."
    I-006 [IN:TOL, IS:FAM, E:DRV] "For S(t,t+1,v) with v prime,
      Z/vZ symmetry breaking requires checking orbit structure
      before assuming equal partitions."
  Residue:
    AR:COD | SAT encoder with symmetry breaking framework (reusable,
      needs different group input)
    AR:CMP | Orbit structure of Z/17Z on 7-subsets of [17]

FRONTIER:
  FR:DED  | Greedy sequential construction [T-001, FM:SIN]
  FR:PRM  | SAT encoding (unsymmetrized solver available) [T-002]
  FR:RTY  | SAT + symmetry breaking (needs correct group) [T-003, FM:PRE]
  FR:UNT  | Algebraic construction via other group actions (e.g., PGL)
  FR:UNT  | Probabilistic local modification
  FR:UNT  | Obstruction proof

RESUMPTION BRIEF:
  The greedy approach is dead. SAT encoding is feasible and a working
  encoder exists (T-002 residue). Symmetry breaking is needed but the
  naive cyclic group assumption failed (T-003). Next agent should either:
  (a) try SAT with a different symmetry group (FR:RTY), or
  (b) attempt unsymmetrized SAT with a better solver/timeout (FR:PRM), or
  (c) try a fundamentally different approach (FR:UNT entries).
  Do NOT retry greedy construction (FR:DED) or cyclic symmetry
  breaking without a different group (AX-T5).
```

---

## 13. Integration with EPCL

### 13.1 Attachment Points

A TRAIL record attaches to an EPCL analysis at three points:

```
EPCL Phase 0 (Assertion)  ← TRAIL.targets reference clause IDs from here
EPCL Phase 2 (Decomposition) ← TRAIL.strategy aligns with decomposition steps
EPCL Phase 4 (Verdict)    ← TRAIL.frontier informs CHANGE_CONDITION
```

### 13.2 Verdict Interaction

TRAIL does not override EPCL verdicts, but it enriches them:

```
EPCL Verdict V:OPN + TRAIL with 5 failed trials
  → "V:OPN. 5 strategies attempted; 1 excluded (greedy), 2 partial
     (SAT encoding feasible, symmetry breaking open), 2 untried
     (algebraic, probabilistic). See TRAIL record."

EPCL Verdict V:UNA + TRAIL with 0 trials
  → "V:UNA. No strategies attempted."

EPCL Verdict V:UNA + TRAIL with 3 failed trials
  → "V:UNA. 3 strategies attempted, all failed. Frontier has 4
     remaining viable strategies. See TRAIL record."
```

The difference between V:UNA-with-no-trials and V:UNA-with-exhausted-frontier
is invisible to EPCL alone. TRAIL makes it visible.

### 13.3 Cross-Agent Protocol

When Agent B receives a TRAIL record from Agent A:

```
RULE XA-1: Agent B MUST read the full TRAIL record before
           choosing a strategy.
RULE XA-2: Agent B MUST check the frontier and respect FR:DED.
RULE XA-3: Agent B SHOULD prioritize FR:PRM > FR:RTY > FR:VIA > FR:UNT.
RULE XA-4: Agent B MUST NOT claim insights from Agent A's trials
           as its own. Provenance is preserved.
RULE XA-5: Agent B APPENDS to the TRAIL record. It does not
           start a new one (unless the EPCL assertion changes).
```

---

## 14. Glossary

| Term | ICAO Analog | Meaning |
|------|-------------|---------|
| TRAIL | Annex 13 (Investigation) | This controlled language for trial records |
| TRIAL | Flight | One attempt at solving (or part of solving) the problem |
| STRATEGY | Flight plan route | The approach chosen |
| EXECUTION | Actual flight path | What actually happened |
| OUTCOME | Landing result | Did the trial succeed, partially succeed, or fail? |
| FAILURE_MODE | Cause/factor finding | Why the trial failed — and whose fault |
| INSIGHT | Safety recommendation | What was learned that prevents recurrence |
| RESIDUE | Salvageable wreckage | Useful artifacts from a failed trial |
| FRONTIER | Route options remaining | What strategies are still viable |
| FR:DED | Route closed (NOTAM) | Strategy permanently excluded |
| FR:PRM | Preferred route | Strategy with partial progress |
| FR:UNT | Uncharted route | Strategy not yet attempted |
| RESUMPTION BRIEF | Handoff briefing | Summary for the next agent |

---

## 15. Versioning

TRAIL is extensible using the same rules as EPCL §13:
- New strategy types, failure modes, insight types via proposal
- New artifact types as needed
- Anti-patterns added as discovered in practice
- Patch (new TP), minor (new terms/rules), major (axiom changes)

Current taxonomy sizes (v0.1.0):
- 7 axioms
- 11 strategy types
- 7 strategy bases
- 4 novelty codes
- 8 halt reasons
- 6 outcome codes
- 8 failure modes
- 8 insight types
- 4 insight scopes
- 7 artifact types
- 6 frontier statuses
- 10 anti-patterns

All terms are designed to be:
- **Compatible** with EPCL — references, never redefines
- **Actionable** — every record element informs the next decision
- **Honest** — FM:UND and TO:DEF are never wrong
- **Immutable** — history is appended, never edited
- **Resumable** — any agent can pick up from the frontier
