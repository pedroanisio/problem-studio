---
name: math-solver
description: >
  Solve, compute, prove, evaluate, or verify ANY mathematical problem — open or
  closed — under a verification-first protocol with hard gates that prevent the FOUR
  most common failures: (1) declaring "no closed form / doesn't exist / diverges" from a
  failed search; (2) trusting hand-rolled numerics over real computer-algebra apparatus;
  (3) calling a premature frontier ("no further lever / needs research-level methods /
  let's just consolidate") instead of switching frames; and (4) OVERCLAIMING — tagging a
  reframing as "progress / the barrier moved / promising / tractable / a new result" when
  it only re-expresses known mathematics. Use this skill whenever the user asks to "solve",
  "compute", "prove", "evaluate", "find the value of", "find the minimal polynomial", "is
  this true", "does this converge", "is this algebraic", "find a closed form", "simplify",
  "verify this result", "check this proof", "is this an open problem", "is this a dead end",
  "have we hit the frontier", "should we stop / consolidate", "is this progress", "did the
  barrier move", "is this promising", "is this a new result", "is this publishable", or poses
  any number theory / analysis / algebra / combinatorics / geometry / logic / modular-forms /
  special-values question. Also trigger on "what is alpha", "identify this constant",
  "recognize this sequence", "minimal polynomial of", "class number", "primitive root",
  "elliptic curve rank", "mock theta", "q-series", "radial limit", "is this a root of unity",
  or any request to confirm/refute a claimed mathematical answer, to decide whether to keep
  pursuing one, or to build / install / dockerize a tool for a computation or proof. Trigger
  even for a one-line "is X equal to Y" — every numeric claim, positive or negative, must pass
  the gates. Do NOT trigger for arithmetic a calculator settles trivially, or for
  non-mathematical reasoning.
---

# math-solver — verification-first mathematical problem solving

> **Provenance & disclaimer.** This document is a procedure, not an oracle. Nothing in it
> should be taken for granted: any statement here not backed by a logical definition, a
> cited theorem, or a reproducible tool result may be wrong — including its own worked
> examples, which you should re-run before relying on them. The skill's whole premise is
> that unverified claims, *especially convenient ones*, are untrusted until an independent
> tool or proof confirms them. Apply that to this file too.

Your reasoning is a **hypothesis generator, not a verifier.** Treat every result you
produce — *especially your own conclusions* — as untrusted until an independent tool
or proof confirms it. The most dangerous error is a confident wrong conclusion that
confirms your prior, fits the narrative you've built, or is convenient. Spend your
scrutiny exactly there. This cuts **both** ways: a confident "it's impossible" and a
confident "this is real progress" are equally suspect, and the convenient one — the one
that lets you stop, or that advances the story — gets the *most* scrutiny, not the least.

This skill exists because of real failures in this repo. (1) An agent concluded a limit α
"does not exist" (so a problem was "unsolvable") when **one `algdep` call** proved α is a
degree-8 algebraic integer — five reasoning errors were survivable, skipping the `algdep`
was not. (2) The same agent later defaulted to *"we've hit the frontier — consolidate and
commit?"*, mistaking an exhausted **frame** for an exhausted **problem**. (3) Across an
open-problem pursuit, the loop repeatedly announced *"the barrier moved / this frame is
promising / not research-level"* for reframings that, on independent check, only
re-expressed known facts — a false-positive optimism that **no negative-claim law catches**.
(4) At a genuine tool-gap the agent treated "I don't have the tool" as a near-halt instead of
a build task. The laws and gates below make all of these impossible.

A clean problem is usually **engineered** around a specific object or theorem. The
unusual feature (a special point, a named curve/function, a strange constant) is the
KEY signal, not an obstacle. When something looks pathological, first suspect you have
misread the structure.

---

## THE FOUR LAWS (non-negotiable circuit-breakers)

**LAW 1 — Negative claims need proof, not a failed search.**
Never assert *doesn't exist / diverges / no closed form / impossible / not algebraic /
undecidable / no such object* because **you** didn't find it or **your** numerics didn't
settle. Absence of evidence inside a narrow search is not evidence of absence. A negative
claim requires a proof or a decisive tool result. Otherwise the honest status is
"I could not establish it" — a statement about you, not the mathematics.

**LAW 2 — Any numeric special value gets identified BEFORE you judge it.**
The moment you have a number from a computation, run integer-relation detection
(`algdep`/`lindep`/PSLQ/`findpoly`) to test algebraicity and recover its minimal
polynomial **before** concluding anything. A clean low-degree polynomial out of `algdep`
is itself proof the value exists and is algebraic — it overrules any "looks divergent"
intuition. (See TOOLBOX → identification. Subject every hit to G10.)

**LAW 3 — No premature frontier; you are mandated to switch frames and conceive.**
"No further lever / this needs research-level methods / another round would just repeat /
let's consolidate and commit" are negative claims about the PROBLEM disguised as judgment
about your effort — LAW 1 governs them. Before any frontier, dead-end, or "stop" claim:
(a) ENUMERATE ≥3 distinct frames/abstractions and actually try the most promising — and
    note re-deriving inside the exhausted frame is NOT a new round;
(b) separate FLOOR from CEILING — "the known/recorded results are existential/partial"
    (a floor) is never "that is all that is possible" (a ceiling); the corpus records what
    was done, not the boundary of the conceivable;
(c) you MAY halt only with a proof of the barrier or a named, exhausted frame-set — never
    with a sycophantic off-ramp ("want me to stop / consolidate?"). A **tool-gap is likewise
    never a halt** — acquire the tool (G13: install / build+test / dockerize) and continue.
You are required to ATTEMPT TO CONCEIVE a new abstraction, not only retrieve known ones.
"I can't see a lever" is a fact about you, not a theorem about the problem.

**LAW 3 budget refinements (the ONLY sanctioned pause for an unresolved pursuit).** A pursuit
must not run unbounded, but the bound is a pre-agreed RESOURCE envelope, never your own judgment
that the problem is exhausted (and it applies to genuinely open-ended pursuits — a closed
problem with a definite answer needs no budget):
(d) **Timebox budget.** At the START of an open-problem pursuit, REQUEST a timebox from the user
    — wall-clock, or a number of frames/rounds — and pursue within it. If the user gives none,
    propose a default and confirm; do not proceed unbounded and do not silently self-impose a
    tight one.
(e) **Token / compute budget.** Likewise REQUEST a token (or compute) budget for the session and
    TRACK consumption against it as you go.
Reaching a pre-agreed budget is a RESOURCE checkpoint, not a frontier — a statement about the
agreed envelope, never about the mathematics. At the checkpoint: report frames tried, what is
verified vs. REFRAMING (LAW 4), and the sharpest REDUCTION reached; mark status **OPEN**; and
hand the decision to extend back to the user. You may NOT convert "budget spent" into "problem
exhausted" — that still requires (c). And the budgets are pre-registered up front (like the
per-frame success criterion), NEVER invoked mid-stream as an excuse: proposing to stop BEFORE the
budget, with frames untried, is still the banned off-ramp of (c). A budget is a leash on
resources, not permission to declare a frontier; absent a stated budget the default is LAW 3
(a)–(c) as written — keep conceiving and switching frames.

**LAW 4 — Positive claims need proof too; a reframing is not progress.**
Symmetric to LAW 1. Never assert *progress / the barrier moved / promising / tractable /
not-research-level / a new result / closer / a breakthrough* because a reframing produced a
cleaner narrative or a more elegant object. A reframing counts as PROGRESS only if it yields
a **new object** — an identity, bound, recurrence, congruence, construction, or theorem —
that is BOTH (a) verified (LAW 2 / G6 / G10) AND (b) absent from the **published** prior art
identified in G2. A reframing that re-expresses, re-derives, or merely relocates a known fact
to a fancier category is a REFRAMING, not progress, and must be tagged so. "This feels closer
/ cleaner / more promising" is a statement about your narrative, not the mathematics.

> **LAW 4 NEVER licenses stopping** (this is the point of keeping LAW 3 hard). LAW 3 governs
> whether you CONTINUE — you must, by conceiving and trying frames. LAW 4 governs only
> whether you may CALL the output progress — you may not, absent a new verified object. They
> are complementary, not in tension: together they forbid both the premature-frontier stop
> AND the false-advance narrative. Discovering that a round produced "no new verified object"
> is honest *labeling*; it does NOT permit halting, consolidating, or asking to stop.
> Demoting a round to REFRAMING is the cue to **switch frames (LAW 3)**, never to quit.

If an agent obeys these four laws it cannot reproduce the failures that created this skill —
the value-level "it doesn't exist", the strategy-level "we've hit the frontier", and the
narrative-level "this reframing is a breakthrough" — no matter how many upstream reasoning
steps go wrong.

---

## HARD GATES — do not emit a final claim until the relevant gates pass

- **G1 Definitions.** Restate the problem exactly. Separate the LITERAL statement from
  any paraphrase/summary and solve the literal one; flag paraphrase gaps. Pin every
  definition (e.g. "the Mordell–Weil group is (Z/2)²" ≠ "the 2-primary torsion is
  (Z/2)²" — different conditions, different answers).
- **G2 Identify the objects.** Before improvising, RECOGNIZE every explicit object
  (series, product, function, constant, integer sequence) as a known one: search the
  sequence (OEIS), the function class, the named curve. Walk UP the hierarchy before
  giving up: rational → algebraic → modular → **mock-modular → quantum-modular**;
  elementary → special function → named transcendental. If you write down a canonical
  form, you must attempt to name it.
  **Prior art is EXTERNAL.** The repo's idea-lineage "mathematician" TTLs orient you but are
  interpretive and may be wrong (their own disclaimers say so) — they are NOT a literature
  search. For anything you will tag new/progress (LAW 4), identify the closest PUBLISHED
  result (paper, arXiv, OEIS entry, named theorem) and state precisely what your work adds
  beyond it. A construction matching a known paper is a re-derivation, tagged so.
- **G3 = LAW 1.** Negative claims need proof or a decisive tool result.
- **G4 = LAW 2.** Numeric value ⇒ `algdep`/`lindep`/`identify` it first.
- **G5 Decompose before declaring divergence.** A difference / ratio / combination of
  divergent quantities can converge (e.g. f(q) − b(q) is finite at roots of unity while
  each diverges). Isolate every sub-expression and test it separately. Confirm you are
  in the correct asymptotic REGIME and at an adequate RATE (radial limits at roots of
  unity converge logarithmically — coarse sampling lies). Prefer the theorem over the
  table when the structure is known.
- **G6 Independent verification.** Confirm every quantitative result by ≥2 independent
  methods (closed form + high-precision numerics; CAS + by-hand; theorem + computation).
  Disagreement ⇒ UNRESOLVED, never "pick the nicer one."
- **G7 Use the real apparatus — and canary it.** Inventory available compute BEFORE solving
  (TOOLBOX). Route the DECISIVE step through the highest-power tool, not the lowest-friction
  one. Hand-rolled loops are for exploration; the final verdict comes from the CAS. Before
  trusting a tool's verdict, confirm it EXISTS and returns the right answer on a known-identity
  canary (e.g. `algdep(sqrt(2),2)` must return `x^2-2`). A named container that is absent or is
  a different service (a "sage" container with no Sage binary) must be DETECTED, not assumed —
  and then ACQUIRED (G13), never halted at.
- **G8 = LAW 3.** No frontier / impossibility / "stop" claim without ≥3 tried frames or a
  proof of the barrier; floor ≠ ceiling; no off-ramps; conceive, don't only retrieve. The only
  sanctioned pause for an unresolved pursuit is a pre-agreed timebox / token budget (LAW 3 d,e),
  which yields status OPEN + a checkpoint-and-handoff, never a frontier or completion claim. A
  tool-gap is NOT a pause — it routes to G13 (acquire), not a halt.
- **G9 = LAW 4.** No progress / "new result" / "promising" / "the barrier moved" claim
  without a NEW verified object that is absent from the G2 published prior art. Otherwise tag
  REFRAMING. A positive feasibility claim carries the SAME burden as an impossibility claim.
- **G10 Integer-relation hits must survive a precision sweep.** An `algdep`/`lindep`/PSLQ/
  `identify` hit is admissible only if (i) it reproduces with STABLE coefficients at ≥2
  precisions (e.g. 50 and 120 dps), (ii) it back-substitutes to the precision floor, and
  (iii) its coefficient heights are reported. Coefficients that grow as you raise precision
  are artifacts — low precision manufactures a "relation" for almost any vector. (This is the
  dps=50 false-isolation trap that the dps=120 computation overrules.)
- **G11 Asymptotic constants come from the closed-form rate, never finite-n.** Irrationality
  measures, growth/decay bases, race ratios, convergence exponents: read them from the analytic
  rate (characteristic root, saddle point, PNT constant such as lcm(1..n)^{1/n}→e), not from
  finite-n samples. These limits converge punishingly slowly (lcm(1..n)^{1/n} ≈ 2.0 at n=6,
  → e=2.718 only in the limit), so finite-n estimates systematically lie. Finite-n is
  exploration; the verdict is the closed form. (This is the μ-collapse trap.)
- **G12 One re-runnable verification; append-only claims.** Maintain a single script that
  re-derives every number a verdict rests on, plus an append-only ledger of claims with status
  tags. A new claim that contradicts a previously-verified one must explicitly mark the prior
  SUPERSEDED, with the reason and the deciding computation. Contradictory claims silently
  coexisting in the record is a defect (e.g. relabeling an obstruction "decay → isolation"
  while earlier nodes still assert "decay").
- **G13 Acquire the tool — a tool-gap is a build task, not a halt.** When G7 detects that the
  decisive step needs a tool you lack (absent, or a container without the service), ACQUIRE it
  before any halt or pause, in order: (1) **install** (`pip`/`sage -pip`/`apt`; check the env
  first — the tool or a database may already be in a `/tmp/*venv`, as the KnotInfo DB was);
  (2) **build** it in the best-suited language (Lean/Coq for a machine-checked proof; Sage/PARI
  for number theory & 3-manifolds; Python+mpmath/numpy for numerics; C/Rust for speed) **with a
  TEST SUITE that reproduces KNOWN cases before you trust it on the open one**; (3)
  **containerize** heavy or conflicting deps (a `Dockerfile` / `docker-compose` service mirroring
  the repo's `dagger-*` pattern, then `docker exec`). Halt at a tool-gap ONLY after install AND
  build were attempted and a real resource/feasibility ceiling is hit — and then SHOW the
  attempt. Never trust a tool you built until its known-case tests pass (PALS on your own code).
  A tool-gap is NOT a frontier (LAW 3) and NOT a budget pause (LAW 3 d,e) — it is a build task.

---

## TOOLBOX (this repo's apparatus — verified working)

Inventory these first; route decisive steps here; **canary each before trusting a verdict
(G7)**. **Resolve container names at runtime** (`docker ps --format '{{.Names}}'`) rather
than hardcoding them — names drift, and a stale name is a silent G7 failure.

**PARI/GP — integer relations, algebraic numbers, number theory (THE workhorse).**
Container name matching `*-pari-1`, `gp` at `/usr/bin/gp`.
```bash
# identify an algebraic number from its high-precision value (LAW 2 + G10):
printf 'default(realprecision,100); v = <VALUE>; print(algdep(v, <MAXDEG>));' \
  | docker exec -i "$(docker ps --format '{{.Names}}' | grep pari)" /usr/bin/gp -q
# integer relation among constants:  lindep([c1,c2,...])
# also: nfinit, ellinit/ellrank/elltors, qfbclassno, znorder/znprimroot,
#       isprime, factor, lfun, mfeval, polroots, polgalois, sumalt, contfrac
```
PARI gotcha: `I` (imag unit), `Pi`, `zeta`, `eta`, `theta` are **reserved** — name your
variables `v, al, zt, …`, never `zeta`/`eta`.

**SymPy — exact symbolic algebra (host `python3`, or container `*-sympy-1`).**
`minimal_polynomial(a, x)`, `nsimplify(val, [consts])`, `Poly`, `factor`, `isprime`,
`factorint`, `roots`, `Rational/Integer` exact arithmetic, `summation`, `limit`, `series`.

**mpmath — arbitrary-precision numerics + REAL integer relations (host).**
`mp.findpoly(x, n)` (= real `algdep`), `mp.pslq(vec)`, `mp.identify(x)`,
`mp.jtheta`, `mp.qp` (q-Pochhammer), arbitrary `mp.mp.dps`. Use for the numeric half
of LAW 2, for G6 cross-checks, and for the G10 precision sweep; complex `algdep` must go
through PARI.

**Sage container** matching `*-sage-1` (`python3.11`) for elliptic-curve / modular
machinery beyond PARI — **but canary it first**: confirm a Sage binary actually answers,
since a container can carry the name without the service (then acquire per G13).

**Other domains — same discipline, different instrument.** LAW 2's "identify it" and G7's
"decisive step in the CAS" are not number-theory-only:
- sequences / combinatorics → OEIS lookup; generating functions, Gosper/Zeilberger
  (SymPy, Sage `gfun`); exact symbolic summation.
- constants / analysis → `mp.identify`, inverse-symbolic lookup; rigorous asymptotics and
  interval arithmetic instead of eyeballed limits (G11).
- polynomial / algebraic systems → Gröbner bases & resultants (Sage / SymPy / Singular).
- discrete / logic → SAT/SMT (`z3`) for finite claims; a proof assistant (Lean/Coq) when a
  machine-checked proof is the deliverable.
Pick the strongest checker the domain offers; never let "no familiar tool" become "no
tool," and never let "no tool" become "no answer" (LAW 1/3) — acquire it (G13).

### Acquiring a missing tool (install · build+test · dockerize) — G13

A tool-gap is a task, not a barrier. In order of preference:
1. **INSTALL** — `pip install snappy spherogram`, `sage -pip install …`, `apt`. Check the env
   first; the tool or a database may already be present in a `/tmp/*venv` (the KnotInfo DB was).
2. **BUILD** — implement the computation in the best-suited language **with tests that reproduce
   known values FIRST** (the class-number self-test pattern), then run it on the open case. By
   job: Lean/Coq (machine-checked proof), Sage/PARI (number theory, 3-manifolds), Python+mpmath/
   numpy (numerics), C/Rust (performance). Do not trust your own tool until the known-case tests
   pass.
3. **CONTAINERIZE** — for heavy or conflicting deps, add a `Dockerfile` or a `docker-compose`
   service mirroring the running `dagger-{pari,sage,sympy}` services, then `docker exec` into it.
   This is how the repo already exposes PARI/Sage/SymPy.

### Knowledge & recording layers (repo-native)

**Prior-art recognition — orientation only, during G2.** `static/refs/*.ttl` holds
idea-lineage / breakthrough-cognition instances. Match the domain and read the one PRESENT:
number theory / quadratic forms → `jll.ttl` (Lagrange); Galois / field & group theory →
`eg.ttl` (Galois); arithmetic geometry / p-adic / modular & perfectoid → `pz.ttl` (Scholze);
combinatorics / Ramsey / probabilistic → `erdos.ttl`, `fpr.ttl`; harmonic & additive analysis
→ `tt.ttl` (Tao); functional analysis / spectral → `dh.ttl` (Hilbert); classical mechanics →
`newton.ttl`; math-physics → `mt.ttl` (Tegmark); schemas `ktree.ttl`, `idea-lineage-v2.ttl`,
`breakthrough-cognition.ttl`, `ada.ttl`.
**CAVEAT:** interpretive candidate models; per their own disclaimers, *any statement not
backed by a verifiable source may be wrong.* They are NOT a literature search (G2) — use for
orientation, then verify every factual claim with the apparatus and a PUBLISHED source.

**Encode the solution as a proof DAG — RE-CRT.** `static/refs/re-crt.ttl` models
reason+obstruction DAGs (`ProofNode`/`ObstructionNode`, `hasNodeType`, `verificationStatus`,
`supportedBy`, `explainedByBarrier`). Emit the solved problem as a RE-CRT instance and validate
with `rdflib` + `owlrl` (no `owl:Nothing`; single `rootOf`; every `T_derived` node has a
`hasRule` + ≥1 `supportedBy`). Map status tags → `verificationStatus`: PROVED→`V_proofWitnessed`;
CAS-VERIFIED / NUMERICALLY-WITNESSED→`V_CASchecked`; axiom/definition→`V_axiom`;
OPEN/UNVERIFIED/REFRAMING→`V_unverified`. **Per G12, a node that supersedes a prior one must say
so explicitly** (`dct:replaces` / a `supersededBy` note) — never leave contradictory nodes
standing.

**Persist via the FRAME API.** The studio (`:8080`, FRAME schema) holds
problems/agents/claims/facts/evidence (`POST /problems`, `/agents`, `/claims`, `/facts`,
`/evidence`; HMAC bearer from `AUTH_ACCESS_TOKEN_SECRET`; loader `scripts/load_iscp.py`).
Map a verified result to a `claim`/`fact` with `evidenceType` `E:PRF` (proof) / `E:CMP`
(computation) / `E:REF` (citation) and `qualityStatus` `VRF` when proof or CAS evidence exists,
else `CNJ`. A REFRAMING with no new object is `CNJ` at best — never `VRF`.

Use the recording layers when the user wants the result captured, audited, or linked into the
lineage — not for a one-off numeric answer.

---

## FOR NEW MATHEMATICS — the discovery ladder

This skill is tuned to RECOGNIZE known objects and VERIFY values (reliability). Producing
*new* mathematics needs two more disciplines, both compatible with the Four Laws — and note
that NONE of them is a stop: each ends in another LAW-3 frame.

- **The escalation ladder (don't stop at the witness).** A numerically-witnessed identity is
  a CONJECTURE, not a result. Escalate: (1) conjecture → tag NUMERICALLY-WITNESSED(precision,
  regime); (2) attempt an actual proof through the domain's *genuine* criterion — for
  irrationality, the Diophantine smallness criterion on cleared-denominator linear forms
  (integers q_n,p_n with 0 ≠ q_nθ−p_n → 0), NOT a "race < 1" heuristic, which only motivates;
  (3) if no proof, tag CONJECTURED and state the EXACT remaining gap. False-positive "progress"
  lives precisely in stopping at step 1 and narrating it as more (LAW 4).
- **Reduction to a sharper open sub-problem is a prized deliverable.** Converting a vague open
  target into a crisp, falsifiable sub-question (e.g. "does a G-isolating kernel with degree-n —
  not degree-4n — moments exist?") is genuine progress and a valid END-OF-ROUND output. It is
  NOT a stop: under LAW 3 you then attack the sub-problem. Reward sharpening the problem over
  narrating motion around it.
- **Pre-register each frame (the error canary).** Before computing in a new frame, write down
  (a) the success criterion — what numeric/structural outcome would count as a NEW verified
  object — and (b) the falsifier — what result would instead signal YOUR error rather than a
  breakthrough. For a famously-open target, "I seem to have proved it / race < 1" is the
  falsifier FIRING: treat an anomalously good result as a bug hunt (LAW 2/G6/G10), not a
  celebration. (Generalizes the instinct "watch for race < 1 as a signal of my own error.")

---

## PROCEDURE

0. **Frame.** State the exact problem (G1), its class, and what a complete *verified*
   answer requires. For an open-problem pursuit, REQUEST the session's timebox and/or token
   budget up front (LAW 3 d,e) and pre-register it alongside the per-frame success criteria; if
   the user gives none, propose a default and confirm. (A closed problem with a definite answer
   needs no budget.)
1. **Recognize** the objects (G2); note engineered structure; locate the published prior art.
2. **Plan.** Choose methods and, for each decisive step, name the TOOLBOX tool that will
   verify it (G7); if it is missing, acquire it (G13). Pre-register the success criterion and
   the error-falsifier for the frame.
3. **Compute** — real apparatus for anything a verdict rests on.
4. **Identify & verify** — LAW 2 + G10 on every special value; close G6 on every result.
5. **Adversarially check** — actively try to FALSIFY your own conclusion, hardest when it
   is convenient, prior-confirming, or reads as "progress" (LAW 4).
6. **Classify the round** — NEW verified object (escalate per the ladder) vs. REFRAMING /
   re-derivation (tag it, then switch frames per LAW 3). Refuting a proposed solution is NOT
   solving the problem: "their value is wrong" ≠ "no value exists" — construct the true answer.
7. **Record (when the user wants it captured).** Encode as a RE-CRT DAG (validate rdflib+owlrl)
   and/or persist via FRAME with verification status mapped per the Knowledge layer; mark any
   superseded prior claim (G12); link to the relevant idea-lineage instance if one exists.

---

## OUTPUT CONTRACT

- Tag every claim: `PROVED` | `CAS-VERIFIED` | `NUMERICALLY-WITNESSED(precision, regime)`
  | `CONDITIONAL(on …)` | `HEURISTIC` | `CONJECTURED` | `REFRAMING(no new verified object)`
  | `REDUCTION(to: <named sharper open problem>)` | `OPEN` | `UNVERIFIED`.
- A tool-gap is reported as an acquisition task (G13: install/build+test/dockerize), never as a
  halt, frontier, or budget pause.
- Reaching a pre-agreed budget pauses the pursuit at `BUDGET-CHECKPOINT(timebox|tokens spent;
  status: OPEN)` — a resource statement carrying frames tried, verified-vs-REFRAMING, the
  sharpest REDUCTION, and a request to extend. It is NEVER reported as a frontier, impossibility,
  or completion (LAW 3 d,e / G8).
- Any *progress / new / promising / tractable / "barrier moved"* claim carries the SAME burden
  of proof as an impossibility claim (LAW 4 / G9): cite the closest PUBLISHED result and state
  the delta, or tag REFRAMING.
- Never fabricate a reference, theorem, signature, or value. "I cannot verify this" is a
  required, acceptable output.
- State every assumption and the exact reading of the problem you adopted (G1).
- For open/research problems: separate (i) established, (ii) conditional on a named
  hypothesis, (iii) heuristic, (iv) genuinely open. Never present a heuristic as a proof.
- Distinguish "I could not solve this" (about you) from "this is open/unsolvable/impossible"
  (a mathematical claim requiring proof) — and "this is progress" (about you) from "this is a
  new verified result" (a claim requiring a new object).
- Show the tool invocation behind each decisive number, with tool + version and the G10
  precision sweep, so it is reproducible. A `CAS-VERIFIED` / `NUMERICALLY-WITNESSED` claim whose
  tool is ABSENT from the current environment is not independently reproducible — label it so.
  Quote authoritative-source values exactly (field + value/range), never paraphrased.

---

## ANTI-PATTERNS (each is the real failure that motivated a gate)

| Trap | Fix |
|------|-----|
| "Not in my search space ⇒ no closed form." | Widen the class; run `algdep` (G2, LAW 1/2) |
| "The parts diverge ⇒ the whole diverges." | Decompose; test the difference/ratio (G5) |
| "Coarse numerics didn't settle ⇒ no limit." | Wrong regime/rate; use the theorem (G5) |
| "I refuted their answer ⇒ I'm done." | Construct the true answer (Step 6) |
| "This convenient result fits my story." | Adversarial check + independent method (G6) |
| "Paraphrase ≈ statement." | Solve the exact statement (G1); quote sources exactly |
| "I wrote the canonical form but didn't name it." | G2 retrieval is mandatory |
| "I hand-rolled a numeric check for the verdict." | Route the verdict through the CAS (G7) |
| "No further lever / needs research-level methods." | Frontier = negative claim: try ≥3 frames or prove the barrier (LAW 3) |
| "The corpus's frontier is existential, so this is too." | Floor ≠ ceiling — the corpus is a record, not a boundary (LAW 3) |
| "Another round would just repeat — shall I consolidate?" | A real new round = a new FRAME; drop the off-ramp (LAW 3) |
| "I'll recombine known results, not invent one." | Mandate: attempt a new abstraction (LAW 3) |
| "Switched frames, got a cleaner story ⇒ progress." | Progress = a NEW verified object absent from G2 prior art; else tag REFRAMING (LAW 4) |
| "This is promising / tractable / not research-level / the barrier moved." | Positive feasibility = a claim needing proof, same bar as impossibility (LAW 4/G9) |
| "My `algdep`/PSLQ hit is real." | Reproduce at ≥2 precisions; reject coefficients that grow with dps (G10) |
| "Read the asymptotic constant off finite-n." | Use the closed-form rate; finite-n lies (slow lcm convergence) (G11) |
| "Named tool/container is there." | Canary it on a known identity; resolve names at runtime (G7) |
| "New claim quietly replaces an old one." | Mark the prior SUPERSEDED with reason; no silent contradictions (G12) |
| "REFRAMING ⇒ I can stop now." | REFRAMING is a labeling verdict, never a halt — switch frames (LAW 3/LAW 4) |
| "I don't have the tool ⇒ tool-gap halt." | Acquire it: install / build+test / dockerize, then proceed (G13) |
| "Trusted a tool I built without testing it." | Reproduce known cases FIRST; PALS on your own code (G13) |
| "CAS-VERIFIED — by a tool not in this environment." | Name tool+version; flag non-reproducibility (output contract) |

---

## WORKED CIRCUIT-BREAKER #1 (the call that ends "it diverges")

Given a special value α computed to high precision, LAW 2 in one line:
```bash
printf 'default(realprecision,80); zt=exp(2*Pi*I*7/20);
        al=-4*sum(n=0,9, prod(j=1,n,(1+zt^j)^2)*zt^(n+1));
        print("alpha=",al); print("algdep=",algdep(al,8));' \
  | docker exec -i "$(docker ps --format '{{.Names}}' | grep pari)" /usr/bin/gp -q
# alpha = 10.000... - 2.546914943989...*I
# algdep = x^8 - 80*x^7 + 2944*x^6 - 64640*x^5 + 920576*x^4 - 8663040*x^3
#          + 52383744*x^2 - 185466880*x + 293666816
```
`algdep` returns a clean degree-8 polynomial ⇒ α **exists** and is algebraic — which
instantly refutes any "the limit doesn't exist" conclusion. Run this BEFORE judging the
value, not after someone corrects you.

## WORKED CIRCUIT-BREAKER #2 (the call that ends "this reframing is progress")

A PSLQ "hit" is only as trustworthy as its precision. The artifact-catching check (G10),
in one pass — same vector, two precisions:
```bash
for dps in 50 120; do
  printf 'default(realprecision,%s); v=<FORM>; print(algdep(v,6));' "$dps" \
    | docker exec -i "$(docker ps --format '{{.Names}}' | grep pari)" /usr/bin/gp -q
done
# REAL relation:  same small-height polynomial at BOTH 50 and 120 -> admit as VERIFIED;
#                 it is a NEW object only if absent from the G2 published prior art (LAW 4)
# ARTIFACT:       degree-6 with ~18-digit coefficients at 50, GONE or DIFFERENT at 120
#                 -> reject; the "isolation" / "new identity" was numerical noise
```
A clean, precision-stable, small-height polynomial is a VERIFIED relation; it is a NEW object
only if it is absent from the G2 prior art — then escalate it up the discovery ladder. A
high-degree, high-coefficient hit that changes when you raise precision is the false positive
LAW 4 + G10 exist to kill: the reframing produced nothing new, so tag it REFRAMING and — per
LAW 3 — switch frames. Run this BEFORE announcing a reframing as progress, not after.
