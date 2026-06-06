# SPARC — Structured Problem Attack with Recursive Cognition

## 1. Purpose

SPARC is an operating protocol for AI agents (or human–AI teams)
attempting to propose and validate solutions to open or difficult
problems in mathematics, computer science, physics, and adjacent
formal domains.

**EPCL** answers: *Where are we?* (epistemic state)
**TRAIL** answers: *How did we get here?* (procedural history)
**BCP** answers: *What structural move could change the problem?* (operator search)
**SPARC** answers: *What do I do next, and how do I know it's real?* (protocol)

SPARC orchestrates the other three into a single execution loop
with mandatory tool-call gates (§4) that separate reasoning (where LLMs
are strong) from verification (where LLMs hallucinate).

### 1.1 What SPARC Does

1. **Structures search.** Instead of open-ended "try to solve this,"
   the agent has a finite menu of typed structural moves (7 SBOs,
   2 GBOs) to evaluate against a decomposed problem system. This
   bounds the meta-level search even when the object-level search
   space is unbounded.

2. **Prevents repetition.** TRAIL's frontier tracking and AX-T5
   (REPETITION_IS_WASTE) ensure that failed approaches are never
   retried without new information. Across multi-agent handoffs,
   no work is lost and no dead strategy is revisited.

3. **Enforces honesty.** Mandatory tool-call gates (§4) ensure
   that every factual claim, computation, citation, and clause
   check passes through an external verification mechanism before
   it can contribute to a verdict. Text generation alone never
   constitutes evidence above E:HEU.

4. **Produces value even on failure.** Every attempt, successful
   or not, produces a structured TRAIL record with insights,
   exclusions, and residue. A session that fails to solve the
   problem still narrows the search space for the next agent.

### 1.2 What SPARC Does Not Do

1. **It does not amplify capability.** An agent that cannot perform
   hard mathematical reasoning will not suddenly do so under SPARC.
   The protocol prevents waste, not inability.

2. **It does not replace domain expertise.** The BCP structural
   scan suggests TYPES of moves. The specific instantiation of a
   move (e.g., which representation to shift to, which invariant
   to look for) requires mathematical knowledge the protocol
   cannot supply.

3. **It does not guarantee correctness.** Even with tool gates,
   the reasoning chain between verified steps may contain errors.
   Tool verification catches computational mistakes, fake citations,
   and unchecked clauses. It does not catch subtle logical errors
   in proof strategy. Full formal verification (§3, TL:FV)
   is the only mechanism that approaches this, and it is expensive.

4. **It does not replace peer review.** A V:SOL verdict under
   SPARC means: all verdict-critical clauses have tool-verified
   evidence. It does NOT mean: the result is certainly correct
   and ready for publication. SPARC-verified results should still
   be subjected to independent human review.

---

## 2. Core Axioms

These axioms govern the SPARC protocol. They extend (never
contradict) the axioms of EPCL, TRAIL, and BCP.

```
AX-S1  REASONING ≠ VERIFICATION
       Text generation by an LLM constitutes REASONING, which
       is valuable for search, analogy, and strategy selection.
       It does NOT constitute VERIFICATION, which requires an
       external tool producing an independently checkable result.
       Conflating them is the fundamental failure mode SPARC
       exists to prevent.

AX-S2  TOOLS_ARE_EVIDENCE_SOURCES
       Every EPCL evidence type above E:HEU implies a tool call.
       E:CMP requires a computation tool. E:REF requires a search
       tool. E:PRF requires a proof assistant or, at minimum,
       a CAS-verified derivation. E:ENM requires an exhaustive
       enumeration tool. Without the corresponding tool call,
       the evidence type is E:HEU regardless of how convincing
       the reasoning appears.

AX-S3  GATES_ARE_MANDATORY
       The tool-call gates defined in §6 are protocol requirements,
       not suggestions. An agent that skips a gate has violated the
       protocol. The resulting output is INVALID under SPARC even
       if it happens to be correct, because the correctness is
       unverified. (Analogy: an aircraft that lands safely without
       clearance has still violated procedure.)

AX-S4  CHEAP_REASONING_EXPENSIVE_VERIFICATION
       The agent should reason freely and extensively during
       search phases (Loops 1-2, §5). Reasoning is the agent's
       comparative advantage. But the moment a claim transitions
       from exploratory (EPCL status UNK or conjecture) to
       asserted (EPCL status ASR or higher), a tool must validate
       it. The protocol exploits this asymmetry deliberately.

AX-S5  STRUCTURED_FAILURE > UNSTRUCTURED_SUCCESS
       A SPARC session that fails to solve the problem but
       produces a clean TRAIL record with verified insights,
       exclusions, and an updated frontier is MORE VALUABLE
       than a session that produces a claimed solution with
       unverified clauses. The former enables the next agent.
       The latter wastes everyone's time when the solution
       turns out to be wrong.

AX-S6  STATE_MUST_PERSIST
       The EPCL assertion, S-tuple, BCP structural scan, and
       TRAIL record must persist across turns and across agents.
       Without persistence, the protocol degrades to single-shot
       attempts with no memory, and AX-T5 (repetition prevention)
       cannot be enforced.

AX-S7  TOOL_FAILURE_IS_INFORMATION
       A CAS that returns an error, a solver that times out, a
       search that finds nothing — these are REAL RESULTS that
       get recorded as TRAIL execution steps. They are never
       silently dropped. A timeout is evidence of FM:CPX.
       An empty search is evidence of E:NIL for that query.
       (Mirrors TRAIL AX-T1: FAILURE ≠ WASTE.)
```

---

## 3. Tool Taxonomy

SPARC requires five classes of tools. The protocol does not
prescribe specific implementations — it prescribes capabilities
and the evidence types each class can produce.

### 3.1 Tool Classes

| Class | Code | Capability | Evidence Produced | Examples |
|-------|------|------------|-------------------|----------|
| **Symbolic Computation** | `TL:CAS` | Algebraic manipulation, equation solving, series expansion, factoring, group enumeration, combinatorial computation | E:CMP, E:ENM | SageMath, Mathematica, SymPy, GAP |
| **Formal Verification** | `TL:FV` | Machine-checked proofs; type-checked derivations | E:PRF | Lean, Coq, Isabelle, Agda |
| **Literature Search** | `TL:LIT` | Retrieve papers, theorems, survey results; check problem status | E:REF | arXiv, MathSciNet, Semantic Scholar, OEIS, zbMATH, web search |
| **Constraint Solving** | `TL:SAT` | SAT, SMT, ILP, SDP, CSP solving; model checking | E:CMP, E:ENM | Z3, CaDiCaL, Gurobi, CPLEX, DRAT checkers |
| **State Persistence** | `TL:STO` | Read/write structured state across turns and agents | *(infrastructure)* | File system, database, structured storage |

### 3.2 Tool Rules

```
RULE TL-1: The agent MUST verify tool availability before beginning
           a SPARC session. Missing tools constrain which evidence
           types can be produced and which verdicts are reachable.

RULE TL-2: If TL:CAS is unavailable, E:CMP evidence CANNOT be
           produced. The maximum reachable evidence for computational
           claims is E:HEU. This limits verdicts to V:RUV at best
           for problems requiring computation.

RULE TL-3: If TL:LIT is unavailable, E:REF evidence CANNOT be
           produced. The maximum reachable evidence for citations
           is E:RCL. All recalled theorems remain unverified.

RULE TL-4: If TL:FV is unavailable, E:PRF evidence is achievable
           via TL:CAS ONLY for proofs fully reducible to symbolic
           computation (algebraic identities, polynomial equality,
           group-order calculations). For proofs requiring logical
           structure beyond symbolic verification, E:DRV is the
           ceiling. Informal proofs without any tool verification
           produce E:DRV at best, never E:PRF.

RULE TL-5: If TL:STO is unavailable, multi-turn and multi-agent
           operation is degraded. The agent MUST note this limitation
           in the session record. Single-turn operation remains valid
           but AX-S6 cannot be fully satisfied.

RULE TL-6: Tool outputs are EVIDENCE, not ORACLES. A CAS can have
           bugs. A search can miss results. Tool outputs have high
           but not absolute reliability. The agent may note tool
           limitations but should not use them as an excuse to skip
           tool calls.
```

### 3.3 Evidence-to-Tool Mapping

This table is the enforcement mechanism for AX-S2.

| Evidence Type | Code | Required Tool Class | Without Tool |
|---------------|------|---------------------|--------------|
| BY_PROOF | E:PRF | TL:FV (required for general proofs); TL:CAS (sufficient only for proofs fully reducible to symbolic computation — e.g., algebraic identities, polynomial equality) | Downgrade to E:DRV |
| BY_COMPUTATION | E:CMP | TL:CAS or TL:SAT | Downgrade to E:HEU |
| BY_ENUMERATION | E:ENM | TL:CAS or TL:SAT | Downgrade to E:HEU |
| BY_REFERENCE | E:REF | TL:LIT | Downgrade to E:RCL |
| BY_DERIVATION | E:DRV | *(reasoning — no tool required)* | Valid as-is |
| BY_RECALL | E:RCL | *(no tool)* | Valid as-is |
| BY_HEURISTIC | E:HEU | *(no tool)* | Valid as-is |
| BY_AUTHORITY | E:AUT | *(no tool)* | Valid as-is |
| NO_EVIDENCE | E:NIL | *(no tool)* | Valid as-is |

---

## 4. Mandatory Tool-Call Gates

These are protocol checkpoints where a tool call MUST occur
before the agent may proceed. Skipping a gate violates AX-S3.

### 4.1 Gate Definitions

| Gate | Code | When | Required Tool | What It Prevents |
|------|------|------|---------------|------------------|
| **Literature Gate** | `GT-1` | Before filing EPCL assertion (Loop 1) | TL:LIT | Attacking a solved problem; mis-stating known results; hallucinated problem status |
| **Computation Gate** | `GT-2` | Before tagging any evidence as E:CMP | TL:CAS or TL:SAT | Described-but-not-performed computation (EPCL AP-11) |
| **Verification Gate** | `GT-3` | Before issuing V:SOL | TL:CAS, TL:SAT, or TL:FV | Claiming solved with unchecked clauses (EPCL AP-2) |
| **Reference Gate** | `GT-4` | Before tagging any evidence as E:REF | TL:LIT | Hallucinated citations (EPCL AP-10) |
| **Persistence Gate** | `GT-5` | After every completed TRAIL trial | TL:STO | Lost state; repeated work; broken handoffs |

### 4.2 Gate Rules

```
RULE GT-1: GT-1 (Literature Gate) must be passed BEFORE the EPCL
           assertion is filed. The agent searches for: (a) whether
           the problem is already solved, (b) best known results,
           (c) known obstructions, (d) related open problems.
           The search results populate EPCL Phase 1 (BOUNDARY).

RULE GT-2: GT-2 (Computation Gate) applies to EVERY E:CMP tag
           in the session. "I calculated in my head" is E:HEU.
           "The CAS returned X" is E:CMP. There are no exceptions.
           In-context arithmetic by the LLM is E:HEU regardless
           of whether the result is correct.

RULE GT-3: GT-3 (Verification Gate) applies before V:SOL ONLY.
           For V:RUV, V:OPN, V:UNA, and V:IMP, the standard EPCL
           rules suffice. V:SOL is the highest-stakes verdict and
           gets the hardest gate: EVERY verdict-critical clause
           must have at least one tool-call result supporting its
           CS:SAT status.

RULE GT-4: GT-4 (Reference Gate) applies to EVERY E:REF tag.
           The agent must have retrieved the source. A recalled
           citation that has not been search-verified is E:RCL,
           not E:REF, regardless of the agent's confidence.

RULE GT-5: GT-5 (Persistence Gate) applies after every trial
           completion, not just at session end. If the session
           is interrupted between trials, partial state is
           preserved.

RULE GT-6: When a gate FAILS (tool unavailable, tool errors out,
           tool returns unexpected results), the agent records
           the failure as a TRAIL execution step with the
           appropriate halt reason (HR:ERR, HR:CPX, HR:DEP).
           The gate is NOT bypassed. The agent either retries
           with different parameters, or downgrades the evidence
           type and proceeds with reduced verdict ceiling.
```

### 4.3 Gate Violation Consequences

| Violation | Effect |
|-----------|--------|
| V:SOL issued without GT-3 | Verdict INVALID. Downgrade to V:RUV. |
| E:CMP tagged without GT-2 | Evidence INVALID. Downgrade to E:HEU. |
| E:REF tagged without GT-4 | Evidence INVALID. Downgrade to E:RCL. |
| Assertion filed without GT-1 | Assertion is PROVISIONAL. Must re-check when TL:LIT becomes available. |
| Trial completed without GT-5 | State may be lost. Subsequent agents may repeat work. |

---

## 5. Execution Protocol

SPARC operates as four interlocking loops. Each loop has defined
inputs, outputs, and tool requirements.

### 5.1 Protocol Overview

```
┌──────────────────────────────────────────────────────┐
│                  SPARC EXECUTION LOOP                 │
│                                                      │
│  ┌─────────┐   ┌─────────┐   ┌─────────┐            │
│  │ LOOP 1  │──▶│ LOOP 2  │──▶│ LOOP 3  │──┐         │
│  │ FORMAL- │   │ STRUCT- │   │ ATTEMPT │  │         │
│  │ IZATION │   │ URAL    │   │ EXECU-  │  │         │
│  │         │   │ SCAN    │   │ TION    │  ▼         │
│  │ [GT-1]  │   │         │   │ [GT-2]  │ ┌─────────┐│
│  │ [GT-4]  │   │ (reason-│   │ [GT-4]  │ │ LOOP 4  ││
│  └─────────┘   │  ing —  │   │ [GT-5]  │ │ VERDICT ││
│       ▲        │  no gate)│   └─────────┘ │ CHECK   ││
│       │        └─────────┘                │         ││
│       │                                   │ [GT-2]  ││
│       │         ┌────────────────────────┐│ [GT-3]  ││
│       │         │ TERMINATION            │└────┬────┘│
│       │         │ V:SOL | V:IMP |        │     │     │
│       │         │ FRONTIER_EXHAUSTED |   │     │     │
│       │         │ RESOURCE_LIMIT         │     │     │
│       └─────────┤ else: loop back        │◀────┘     │
│                 └────────────────────────┘            │
└──────────────────────────────────────────────────────┘
```

### 5.2 Loop 1 — Problem Formalization

**Purpose:** Transform a natural-language problem statement into
a fully specified EPCL assertion with S-tuple decomposition.

**Inputs:** Problem statement (from user or upstream agent).
**Outputs:** EPCL assertion, S-tuple, boundary analysis.
**Mandatory gates:** GT-1 (literature), GT-4 (reference).

```
STEP 1.1  RECEIVE problem statement.

STEP 1.2  SEARCH literature [GT-1: TL:LIT].
          Query: problem name, key terms, known results.
          Record: what is solved, what is open, what is conjectured.

STEP 1.3  FILE EPCL assertion (Phase 0).
          For each condition the solution must satisfy:
            — Assign clause type (CL:UNV, CL:EXT, CL:POST, CL:INV, CL:PRE)
            — Assign initial status (CS:UCK for most)
          Tag verdict-critical clauses.

STEP 1.4  DECOMPOSE problem system into S-tuple.
          For each layer of S = (O, A, R, C, I, M):
            — State WHAT currently occupies this layer
            — State the epistemic status of each item (VRF, RCL, ASR, UNK)
          This decomposition is the input to Loop 2.

STEP 1.5  POPULATE EPCL Phase 1 (BOUNDARY).
          KNOWN:         VRF facts from GT-1 search results
          OPEN:          recognized open subproblems
          MISCONCEPTION: common errors or failed approaches in literature
          THEOREM:       relevant named results (with PROVENANCE)

STEP 1.6  PERSIST state [GT-5: TL:STO].
          Save: EPCL assertion, S-tuple, boundary analysis.

STEP 1.7  PRESENT formalization to user for confirmation.
          The agent does NOT proceed to Loop 2 until the
          formalization is accepted (or the agent is operating
          autonomously, in which case it logs the formalization
          and proceeds).
```

### 5.3 Loop 2 — Structural Scan (BCP)

**Purpose:** Systematically evaluate each BCP operator as a
candidate move against the current problem system S.

**Inputs:** S-tuple (from Loop 1 or updated from Loop 4).
**Outputs:** Ranked list of candidate structural moves.
**Mandatory gates:** None. This is a REASONING phase. Tool calls
are optional (e.g., searching for whether a specific representation
shift has been tried in the literature). The agent's comparative
advantage — pattern recognition, analogy, structural intuition —
is fully exploited here.

```
STEP 2.1  For EACH structural operator SBO-1 through SBO-7:

          Ask the DIAGNOSTIC QUESTIONS IN REVERSE — not "did someone
          do this?" but "would doing this help?"

          SBO-1 (Frame Inversion):
            — Is there an assumption in S:A that, if replaced or
              weakened, would make the problem tractable or change
              its character?
            — What would A' look like?
            — Would the original problem become ill-posed under A'?

          SBO-2 (Ontology Expansion):
            — Are there objects that SHOULD exist in S:O but don't?
            — Would introducing richer objects make old entities
              special cases of a more natural structure?
            — (Check SBO-3 discriminator: is this about the objects
              themselves, or about the ambient space?)

          SBO-3 (Dimensional Lift):
            — Can the current objects be embedded into a
              higher-dimensional or richer ambient space?
            — Would the problem become linear, convex, or
              separable in the lifted space?
            — Is the original problem recoverable by projection?

          SBO-4 (Representation Shift):
            — Is the current encoding S:R making the problem
              harder than necessary?
            — Is there a known alternative encoding where analogous
              problems become tractable?
            — What operations are UNNATURAL in the current R that
              would become natural in an alternative?

          SBO-5 (Invariant Discovery):
            — Is there a quantity that might be conserved or
              monotone under the system's dynamics / transformations?
            — Would finding such a quantity constrain the space
              of solutions?
            — Are there symmetries in S that Noether-type reasoning
              could exploit?

          SBO-6 (Constraint Relaxation):
            — Are the constraints S:C making the problem rigid?
            — Would relaxing a constraint yield a solvable
              superproblem from which the original could be recovered?
            — Would relaxation introduce useful continuity or convexity?

          SBO-7 (Meta-Level Escape):
            — Is it possible that the problem is UNDECIDABLE,
              INDEPENDENT, or IMPOSSIBLE within the current S:M?
            — Would proving a limitation be as valuable as a solution?
            — Are there known meta-level results for this problem class?

STEP 2.2  For the top candidates (those where ≥1 diagnostic question
          has a promising answer), apply GENERATIVE OPERATORS:

          GBO-1 (Structural Analogy Transfer):
            — Are there SOLVED problems where this type of SBO
              move worked?
            — What was the specific transformation in the solved case?
            — Does the relational structure (not surface features)
              map to the current problem?

          GBO-2 (Aesthetic Compression Detection):
            — Among the candidate moves, which would produce the
              most structural simplification?
            — Is there a formulation that unifies multiple special
              cases under one principle?
            — Does any candidate have unusual symmetry or compression?

STEP 2.3  RANK candidate moves.
          Ranking criteria (in priority order):
            (a) Diagnostic test affirmative count (more = better)
            (b) GBO support strength (analogy to solved case = strong)
            (c) Feasibility given available tools
            (d) Alignment with TRAIL frontier (prefer FR:PRM > FR:UNT)
            (e) Estimated effort

STEP 2.4  OUTPUT: ranked candidate list with explicit reasoning
          for each candidate's ranking.

STEP 2.5  PERSIST structural scan [GT-5: TL:STO].

NOTE on re-entry (Loop 4 → Loop 2):
  On subsequent iterations, the agent need NOT re-evaluate all
  7 SBOs from scratch. The agent MUST re-evaluate:
    (a) SBOs whose diagnostic answers change due to S-tuple updates
    (b) SBOs newly enabled by TRAIL insights or residue
    (c) The frontier — to confirm FR:DED strategies remain dead
  All other SBO rankings may be carried forward from the prior scan
  with a note that they are inherited, not re-derived.
```

### 5.4 Loop 3 — Attempt Execution (TRAIL)

**Purpose:** Execute the top-ranked candidate structural move
as a TRAIL trial with full documentation.

**Inputs:** Top candidate from Loop 2; current S-tuple; TRAIL frontier.
**Outputs:** TRAIL trial record; updated S-tuple if move succeeded.
**Mandatory gates:** GT-2 (computation), GT-4 (reference), GT-5 (persistence).

```
STEP 3.1  OPEN a TRAIL trial.
          Assign trial ID, timestamp, agent ID.
          Record strategy: type, basis, novelty, prerequisites.
          Record target clauses from EPCL assertion.

STEP 3.2  CHECK prerequisites.
          If the candidate move has prerequisites (e.g., a specific
          algebraic property must hold), verify them BEFORE
          attempting execution.
          — If verification requires computation: GT-2.
          — If verification requires a theorem: GT-4.
          — If prerequisite is FALSE: record FM:PRE, close trial,
            proceed to Step 3.7.

STEP 3.3  EXECUTE the structural move.
          This is the core mathematical work. The agent:
          — Constructs the new object, proof, or encoding
          — Performs intermediate computations via TL:CAS [GT-2]
          — Retrieves needed theorems via TL:LIT [GT-4]
          — Records each execution step as a TRAIL STEP block
            with EPCL status and evidence type

STEP 3.4  ASSESS execution outcome.
          — If execution completed and produced a candidate result:
            record outcome TO:PAR (pending verification) or
            TO:SOL (if verified in Loop 4).
          — If execution halted: record halt reason (HR:*) and
            failure mode (FM:*).
          — If execution produced partial results: record TO:PAR
            with RESIDUE block.

STEP 3.5  EXTRACT insights (mandatory per TRAIL AX-T1 if TO:FAL).
          For each insight: type, statement, scope, evidence, actionable flag.

STEP 3.6  UPDATE frontier.
          Mark current strategy as FR:DED (if FM:SUN),
          FR:PRM (if TO:PAR with residue), or FR:RTY (if FM:EXE/FM:PRE).

STEP 3.7  CLOSE trial. PERSIST full trial record [GT-5: TL:STO].
```

### 5.5 Loop 4 — Verdict Check (EPCL)

**Purpose:** After each attempt, re-check all EPCL clauses
against the current state and issue (or update) a verdict.

**Inputs:** TRAIL trial output; current EPCL assertion; candidate result (if any).
**Outputs:** Clause status updates; verdict; confidence.
**Mandatory gates:** GT-2 (computation), GT-3 (verification for V:SOL), GT-4 (reference).

```
STEP 4.1  For EACH verdict-critical clause (CL:POST, CL:EXT, CL:UNV):
          — If the current trial produced evidence bearing on this
            clause, CHECK it.
          — Checking requires a tool call appropriate to the claim:
              Computational claim → TL:CAS or TL:SAT [GT-2]
              Citation-dependent claim → TL:LIT [GT-4]
              Formal proof claim → TL:FV (if available) [GT-2]
          — Record clause status (CS:SAT, CS:VIO, CS:UCK, CS:UPV)
            with evidence type and tool-call reference.
          NOTE: This step applies to ALL verdicts as a best-practice
          clause audit. The GT-3 gate (§4) is the HARD requirement
          that applies specifically before V:SOL — it mandates that
          EVERY verdict-critical clause has tool-verified CS:SAT
          status. For non-V:SOL verdicts, clause checks that cannot
          be tool-verified are recorded as CS:UCK or CS:UPV without
          blocking the verdict.

STEP 4.2  DERIVE confidence per EPCL §8.2 formula.
          confidence = N_sat / N_crit
          Show the computation explicitly.

STEP 4.3  ISSUE verdict per EPCL §5.5 decision tree.
          — V:SOL only if ALL verdict-critical clauses are CS:SAT
            AND GT-3 is passed.
          — V:RUV if any verdict-critical clause is CS:UCK or CS:UPV.
          — V:IMP only with full PROVENANCE (EPCL RULE V-3).
          — V:OPN with references.
          — V:UNA is always valid.

STEP 4.4  STATE change condition.
          "What would alter this verdict?"
          This informs the next iteration's Loop 2.

STEP 4.5  DECISION: continue or terminate?
          — If V:SOL: TERMINATE with solution.
          — If V:IMP: TERMINATE with impossibility proof.
          — If frontier is EXHAUSTED (all strategies FR:DED):
            TERMINATE with V:UNA + complete TRAIL record.
          — If resource limit reached: TERMINATE with current
            verdict + TRAIL record + frontier.
          — Otherwise: UPDATE S-tuple if the structural move
            partially succeeded, and RETURN TO Loop 2.

STEP 4.6  PERSIST updated state [GT-5: TL:STO].
```

---

## 6. Operator Composition Strategies

The structural scan (Loop 2) evaluates individual SBOs, but many
hard problems require SEQUENCES of operators. This section
provides guidance for systematic composition.

### 6.1 Common Composition Patterns

These are historically observed patterns (from BCP), repurposed
as candidate strategies.

| Pattern | Code | Sequence | Example Precedent |
|---------|------|----------|-------------------|
| **Relax-then-recover** | `CP-1` | SBO-6 → SBO-5 | Relax constraints, find invariant in relaxed space, use invariant to recover original solution |
| **Lift-then-relax** | `CP-2` | SBO-3 → SBO-6 | Embed into higher space, relax integrality, round back. (Goemans–Williamson pattern.) |
| **Re-encode-then-escape** | `CP-3` | SBO-4 → SBO-7 | Change representation to enable meta-level argument. (Gödel arithmetization pattern.) |
| **Expand-then-specialize** | `CP-4` | SBO-2 → SBO-6 | Introduce richer objects, solve in the enriched ontology, restrict to original. (Schwartz distribution pattern.) |
| **Invert-then-re-encode** | `CP-5` | SBO-1 → SBO-4 | Replace foundational assumption, then find the representation natural to the new assumption. (Special relativity → Minkowski spacetime pattern.) |
| **Analogy-guided shift** | `CP-6` | GBO-1 → SBO-4 | Use cross-domain analogy to identify which representation to shift to. (Category theory → programming pattern.) |

### 6.2 Composition Rules

```
RULE CPR-1: Compositions are recorded as multi-trial sequences in
            TRAIL, one trial per operator application.
RULE CPR-2: The agent MAY plan a composition before executing it,
            recording the plan as strategy.description in the
            first trial. But each step is still verified independently.
RULE CPR-3: A composition where step N fails does not necessarily
            invalidate steps 1..N-1. Residue from earlier steps
            may be reusable.
RULE CPR-4: The agent should consider compositions during Loop 2
            (structural scan), not only after single-operator
            attempts have failed. Some problems are recognizably
            composition-shaped from the outset.
```

---

## 7. Multi-Agent Handoff Protocol

SPARC is designed for multi-agent operation: Agent A works on a
problem, produces a partial record, and hands off to Agent B.

### 7.1 Handoff Artifact

A SPARC handoff consists of:

```
HANDOFF {
  epcl_assertion:    <EPCL assertion with current clause statuses>
  s_tuple:           <current S-tuple decomposition>
  bcp_scan:          <most recent structural scan with rankings>
  trail_record:      <full TRAIL record with all trials>
  frontier:          <current frontier status>
  resumption_brief:  <human-readable summary for the next agent>
  tool_inventory:    <which TL:* classes were available to this agent>
  verdict:           <current verdict with confidence>
}
```

### 7.2 Handoff Rules

These extend TRAIL's cross-agent protocol (XA-1 through XA-5).

```
RULE HO-1: Agent B MUST read the full handoff artifact before
           choosing a strategy. (Mirrors TRAIL XA-1.)

RULE HO-2: Agent B MUST respect the frontier. FR:DED strategies
           are DEAD. (Mirrors TRAIL XA-2.)

RULE HO-3: Agent B SHOULD re-evaluate the BCP structural scan
           against the current S-tuple. Agent A's rankings may
           be wrong, or Agent B may have different capabilities.
           However, Agent B must not discard Agent A's scan
           without explanation.

RULE HO-4: Agent B inherits all TRAIL insights and residue.
           If Agent B's tools can re-verify a previously
           VRF-status insight, it SHOULD do so. If not, the
           insight retains its original status.

RULE HO-5: Agent B's tool inventory may differ from Agent A's.
           If Agent B has TL:FV (formal verification) and Agent A
           did not, Agent B can upgrade E:DRV evidence to E:PRF
           by formalizing Agent A's derivations.

RULE HO-6: Agent B APPENDS to the TRAIL record. It does not
           start a new one. (Mirrors TRAIL XA-5.)
```

---

## 8. Formalization Levels

SPARC sessions can operate at different levels of rigor depending
on available tools and problem requirements. Higher levels are
strictly more reliable but more expensive.

### 8.1 Level Definitions

| Level | Code | Tools Required | Evidence Ceiling | Verdict Ceiling | What It Catches |
|-------|------|----------------|------------------|-----------------|-----------------|
| **Reasoning Only** | `FL-0` | TL:STO only | E:DRV | V:RUV | Nothing — pure text generation. Included only as a baseline to measure improvement. |
| **Literature-Verified** | `FL-1` | TL:LIT + TL:STO | E:REF | V:RUV or V:OPN | Hallucinated citations; solved problems attacked unknowingly; mis-stated theorems |
| **Computation-Verified** | `FL-2` | TL:LIT + TL:CAS + TL:STO | E:CMP | V:SOL (with caveat) | All of FL-1 + computational errors; wrong numerical values; faulty enumeration |
| **Solver-Augmented** | `FL-3` | TL:LIT + TL:CAS + TL:SAT + TL:STO | E:CMP + E:ENM | V:SOL | All of FL-2 + constraint satisfaction verification; exhaustive case analysis |
| **Formally Verified** | `FL-4` | All five classes | E:PRF | V:SOL (strongest) | All of FL-3 + logical errors in proof chains; subtle invalid steps |

### 8.2 Level Rules

```
RULE FLR-1: The agent MUST declare its formalization level at
            session start, based on available tools (RULE TL-1).

RULE FLR-2: The declared level sets the ceiling for evidence
            types and verdicts. The agent cannot exceed them.

RULE FLR-3: A verdict issued at FL-2 is strictly more reliable
            than the same verdict at FL-1, and so on. When
            comparing results across agents, formalization level
            is relevant context.

RULE FLR-4: FL-0 (reasoning only) is NOT a valid SPARC
            formalization level for producing V:SOL. It is
            included for comparison purposes. An FL-0 session
            can produce V:RUV, V:OPN, V:UNA, and a structural
            scan, but its V:SOL verdicts are automatically
            downgraded to V:RUV because GT-3 cannot be satisfied.

RULE FLR-5: An agent SHOULD operate at the highest formalization
            level its tools support. Voluntarily operating at a
            lower level when higher is available requires stated
            justification (e.g., time constraints).
```

---

## 9. Session Record Format

A complete SPARC session produces the following record.

### 9.1 Record Structure

```
SPARC SESSION {
  session_id:         <string>
  problem:            <string>           — natural-language problem statement
  agent:              <string>           — agent identifier
  formalization_level: <FL-code>         — declared level (§8)
  tools_available:    [<TL-code>]        — tool inventory
  timestamp_start:    <ISO 8601>
  timestamp_end:      <ISO 8601>

  loop_1_output: {
    epcl_assertion:   <EPCL assertion>
    s_tuple:          <S-tuple>
    boundary:         <EPCL Phase 1>
    gt1_results:      [<search results>] — literature gate evidence
  }

  loop_2_output: {
    structural_scan:  [<SBO candidate assessments>]
    gbo_analysis:     [<GBO application results>]
    ranked_candidates: [<ranked move list>]
  }

  loop_3_output: {
    trail_record:     <full TRAIL record>
  }

  loop_4_output: {
    clause_statuses:  [<clause ID, status, evidence, tool reference>]
    confidence:       <derived value>
    verdict:          <EPCL verdict>
    change_condition: <string>
  }

  termination: {
    reason:           <V:SOL | V:IMP | FRONTIER_EXHAUSTED |
                       RESOURCE_LIMIT | USER_INTERRUPT>
    frontier:         <current frontier>
    resumption_brief: <string>
  }
}
```

---

## 10. Anti-Patterns (NEVER DO)

These extend the anti-pattern registries of EPCL and TRAIL.

| Anti-Pattern | Code | What Happens | Correct Alternative |
|---|---|---|---|
| Skipping GT-1 (literature gate) | `AP-S1` | Attacking a solved problem or mis-stating known results | Search first, always |
| Claiming E:CMP without tool call | `AP-S2` | Described computation, not performed (EPCL AP-11) | Call TL:CAS; record result |
| Issuing V:SOL without GT-3 | `AP-S3` | Unverified solution claim (EPCL AP-2) | Verify all verdict-critical clauses with tools |
| Citing a paper not retrieved | `AP-S4` | Hallucinated citation (EPCL AP-10) | Call TL:LIT; retrieve and confirm |
| Reasoning through a computation instead of computing | `AP-S5` | LLM arithmetic is E:HEU, not E:CMP | Use TL:CAS for ALL arithmetic |
| Skipping Loop 2 (structural scan) | `AP-S6` | Unstructured search; likely repeats known-dead approaches | Evaluate all 7 SBOs systematically |
| Starting from scratch after a handoff | `AP-S7` | Ignoring prior agent's work; violates TRAIL XA-1 | Read full handoff artifact first |
| Treating BCP classification as proof strategy | `AP-S8` | Confusing "which layer to transform" with "how to transform it" | BCP identifies move TYPE; execution requires domain expertise |
| Operating at FL-0 and claiming V:SOL | `AP-S9` | No tool verification; verdict is unreliable | FL-0 ceiling is V:RUV; be honest |
| Silently dropping tool errors | `AP-S10` | Lost information; violated AX-S7 | Record tool failure as TRAIL execution step |
| Running Loop 3 without Loop 2 | `AP-S11` | Attempting a move without evaluating alternatives | Structural scan first, even if brief |
| Applying GBO-2 as if it were formalized | `AP-S12` | GBO-2 is phenomenological; treating it as rigorous overstates confidence | Label GBO-2 insights as CNJ; never as VRF |

---

## 11. Termination Conditions

A SPARC session terminates when any of these conditions is met.

| Condition | Code | Verdict | Frontier State |
|-----------|------|---------|----------------|
| Solution found and verified | `TM-1` | V:SOL | N/A — problem resolved |
| Impossibility proved | `TM-2` | V:IMP | N/A — problem resolved |
| All frontier strategies exhausted | `TM-3` | V:UNA | All FR:DED |
| Resource limit reached | `TM-4` | Best current verdict | Preserved for handoff |
| User interrupt | `TM-5` | Best current verdict | Preserved for handoff |
| Problem shown to be recognized open | `TM-6` | V:OPN | Preserved; agent lacked the capability, not the strategy |

### 11.1 Termination Rules

```
RULE TM-1: TM-1 (V:SOL) requires GT-3 passed. No exceptions.

RULE TM-2: TM-2 (V:IMP) requires full PROVENANCE per EPCL RULE V-3.

RULE TM-3: TM-3 (frontier exhausted) is NOT the same as TM-6
           (recognized open). TM-3 means the AGENT has run out
           of ideas. TM-6 means the FIELD has not solved it.
           (Mirrors EPCL: V:UNA vs V:OPN.)

RULE TM-4: On TM-4 or TM-5, the agent MUST produce a resumption
           brief and persist full state. The next agent should be
           able to continue without loss.

RULE TM-5: Premature termination is not failure. A clean TRAIL
           record with partial progress is valuable (AX-S5).
```

### 11.2 Resource Limits

TM-4 triggers when any declared resource limit is reached. The
agent (or its orchestrator) MUST declare applicable limits at
session start. Common resource dimensions:

| Dimension | Example Threshold | Notes |
|-----------|-------------------|-------|
| Token budget | 100k output tokens | LLM context or billing constraint |
| Wall-clock time | 30 minutes | Real-time deadline |
| Trial count | 5 trials | Bounds exploration breadth |
| Tool-call count | 50 calls | API rate or cost constraint |
| Tool-class budget | 10 TL:CAS calls | Per-tool cost control |

```
RULE RL-1: At least one resource limit MUST be declared. A session
           with no resource limit risks unbounded execution.

RULE RL-2: When a resource limit is within 20% of exhaustion, the
           agent SHOULD begin preparing for graceful termination:
           persist state, draft resumption brief, finalize frontier.
```

---

## 12. Worked Example Skeleton

This shows the protocol's STRUCTURE, not a real solution.
The mathematical content is schematic.

```
═══════════════════════════════════════════════════════
SPARC SESSION: Open Problem X
Agent: model-A | FL: FL-2 | Tools: TL:LIT, TL:CAS, TL:STO
═══════════════════════════════════════════════════════

────── LOOP 1: FORMALIZATION ──────

[GT-1: TL:LIT] Searched: "Open Problem X", "known bounds for X"
  Results: 3 papers found. Best known bound is Y (Author, 2019).
  No full solution known. Problem appears in Survey Z (2021)
  as open.

EPCL ASSERTION:
  CL:UNV-1   "For all n ≥ k, property P(n) holds"     [CS:UCK]
  CL:EXT-1   "There exists a construction C satisfying Q" [CS:UCK]
  CL:POST-1  "C has size ≤ f(n)"                       [CS:UCK]
  CL:PRE-1   "k ≥ 3"                                   [CS:SAT, E:ASR]
  Verdict-critical: CL:UNV-1, CL:EXT-1, CL:POST-1

S-TUPLE:
  S:O  Objects: integers, subsets, graphs (standard combinatorics)
  S:A  Axioms: ZFC; problem assumes P ≠ NP for lower bounds
  S:R  Representation: set-theoretic; incidence matrix notation
  S:C  Constraints: size ≤ f(n); coverage condition
  S:I  Invariants: none known
  S:M  Meta: decidability unknown for these parameters

BOUNDARY:
  KNOWN:  Upper bound f(n) = O(n²) [Author, 2019, VRF via GT-1]
  OPEN:   Tight bound for n < 100 [Survey Z, 2021]
  THEOREM: Existence for n >> 10^6 [Author B, 2015]
            parameter_range: n > 10^6. Does NOT cover n < 100.

[GT-5: TL:STO] State persisted.

────── LOOP 2: STRUCTURAL SCAN ──────

SBO-1 (Frame Inversion):
  Current S:A includes "P ≠ NP assumed." Inverting this
  is not productive — it would weaken results, not strengthen.
  RANK: LOW.

SBO-4 (Representation Shift):
  Current S:R is set-theoretic / incidence matrix.
  Analogous problems (GBO-1: coding theory) use polynomial
  representation over finite fields, where algebraic structure
  enables constructions.
  DIAGNOSTIC: (1) Current encoding makes algebraic operations
  unnatural — YES. (2) Alternative encoding known for related
  problems — YES (RS codes use polynomial evaluation). (3) Not
  merely syntactic — YES (polynomial structure enables new proofs).
  RANK: HIGH. 3/3 diagnostic tests affirmative.

SBO-5 (Invariant Discovery):
  No known invariants for this system. But if SBO-4 succeeds,
  algebraic structure might reveal one.
  RANK: MEDIUM (contingent on SBO-4).

[... remaining SBOs evaluated ...]

RANKED CANDIDATES:
  1. SBO-4 (representation shift to polynomial encoding)  [3/3]
  2. SBO-5 (invariant search, contingent on SBO-4)        [1/3]
  3. SBO-6 (relax size constraint, solve continuous)       [1/3]

[GT-5: TL:STO] Structural scan persisted.

────── LOOP 3: ATTEMPT ──────

TRIAL T-001 [Agent: model-A]
  Strategy: ST:ALG | SBO-4 (polynomial representation shift)
  Basis: SB:DRV (structural scan) + GBO-1 (analogy: RS codes)
  Novelty: NV:NEW
  Prerequisites: finite field F_q with q ≥ n must exist [to check]

  Step 1: Check prerequisite.
    [GT-2: TL:CAS] is_prime_power(100) → False.
    Next prime power ≥ 100: 101 (prime).
    Prerequisite: SATISFIED for q = 101.

  Step 2: Encode problem in F_101[x].
    [GT-2: TL:CAS] Constructed polynomial family.
    Intermediate result: encoding produces n polynomials of degree d.

  Step 3: Check coverage condition under encoding.
    [GT-2: TL:CAS] Coverage matrix has rank r = 87 < 100.
    Coverage is INCOMPLETE. 13 cases not covered by this
    polynomial family.

  Halted: HR:INF (strategy prerequisite — full coverage — not met
    by this polynomial family).
  Outcome: TO:PAR
  Failure Mode: FM:SIN (strategy covers 87/100, not all)

  Insights:
    I-001 [IN:CST, IS:LOC, E:CMP] "Polynomial encoding over F_101
      covers 87/100 cases. Gap is in low-degree regime."
    I-002 [IN:TOL, IS:FAM, E:DRV] "Polynomial encoding works when
      q > n²/4. For n=100, need q > 2500."
    I-003 [IN:BRG, IS:TRN, E:HEU] "The gap structure resembles
      the covering design deficiency problem."

  Residue: polynomial encoder (reusable), partial coverage matrix.

  Frontier update:
    FR:RTY  | Polynomial encoding with larger field (q > 2500)
    FR:UNT  | SBO-5 (invariant search)
    FR:UNT  | SBO-6 (constraint relaxation)

[GT-5: TL:STO] Trial persisted.

────── LOOP 4: VERDICT CHECK ──────

  CL:UNV-1:  CS:UCK (polynomial approach incomplete)
  CL:EXT-1:  CS:UCK (no full construction yet)
  CL:POST-1: CS:UCK (size not verified for incomplete construction)

  Confidence: 0/3 = 0.00
  Verdict: V:UNA

  Change condition: Complete the polynomial construction for q > 2500,
    OR find a different representation that achieves full coverage,
    OR prove impossibility for these parameters.

[GT-5: TL:STO] State persisted.

→ RETURN TO LOOP 2 with updated S-tuple and frontier.

[... subsequent iterations until termination ...]

═══════════════════════════════════════════════════════
TERMINATION: TM-4 (resource limit)
Verdict: V:UNA | Confidence: 0.00
Trials: 3 | Insights: 8 | Frontier: 4 viable strategies
Resumption brief: Polynomial encoding partially works (T-001).
  Needs larger field or different family. SAT approach feasible
  but needs symmetry breaking (T-002). Invariant search not yet
  attempted. See TRAIL record for full details.
═══════════════════════════════════════════════════════
```

---

## 13. Glossary

| Term | EPCL/TRAIL/BCP Analog | Meaning |
|------|----------------------|---------|
| SPARC | — | This operating protocol |
| Loop 1 | EPCL Phase 0–1 | Problem formalization and boundary analysis |
| Loop 2 | BCP structural scan | Systematic operator evaluation |
| Loop 3 | TRAIL trial | Attempt execution with recording |
| Loop 4 | EPCL Phase 3–4 | Clause checking and verdict |
| Gate | — | Mandatory tool-call checkpoint |
| GT-1 through GT-5 | — | The five mandatory gates |
| GT-6 | — | Gate-failure handling rule (retry or downgrade) |
| TL:CAS through TL:STO | — | The five tool classes |
| FL-0 through FL-4 | — | Formalization levels |
| CP-1 through CP-6 | BCP: IND:CMP | Named operator composition patterns |
| CPR-1 through CPR-4 | — | Composition rules (distinct from CP-* pattern codes) |
| FLR-1 through FLR-5 | — | Formalization level rules (distinct from FL-* level codes) |
| TM-1 through TM-6 | EPCL verdicts | Termination conditions |
| AP-S1 through AP-S12 | EPCL: AP-* | SPARC-specific anti-patterns |
| Handoff | TRAIL: XA-* | Transfer of session state between agents |
| Resumption brief | TRAIL §12 | Human-readable summary for next agent |

---

## 14. Versioning

SPARC is extensible using the same conventions as its dependencies:

- New gates require: trigger condition, required tool class,
  violation consequence, and integration with existing loops.
- New composition patterns require: operator sequence, historical
  precedent, and at least one diagnostic scenario.
- New tool classes require: capability definition, evidence types
  produced, and mapping to existing gates.
- Anti-patterns are added as discovered in practice.
- Version bumps: patch (new AP-S*), minor (new terms/rules/gates),
  major (axiom changes or loop restructuring).

Current taxonomy sizes (v0.1.0):
- 7 axioms (AX-S1 through AX-S7)
- 5 tool classes (TL:CAS through TL:STO)
- 5 mandatory gates (GT-1 through GT-5) + 1 gate-failure rule (GT-6)
- 5 formalization levels (FL-0 through FL-4) + 5 formalization rules (FLR-1 through FLR-5)
- 6 composition patterns (CP-1 through CP-6) + 4 composition rules (CPR-1 through CPR-4)
- 6 termination conditions (TM-1 through TM-6) + 2 resource-limit rules (RL-1, RL-2)
- 12 anti-patterns (AP-S1 through AP-S12)
- 4 protocol loops

All terms are designed to be:
- **Enforceable** — gates are mandatory, not advisory
- **Auditable** — every evidence claim traces to a tool call
- **Compatible** — extends EPCL, TRAIL, BCP; never contradicts
- **Honest** — V:UNA and premature termination are always valid
- **Resumable** — any agent can continue from any handoff point
