---
name: math-solver
description: >
  Solve, compute, prove, evaluate, or verify ANY mathematical problem — open or
  closed — under a verification-first protocol with hard gates that prevent the
  three most common failures: declaring "no closed form / doesn't exist / diverges"
  from a failed search; trusting hand-rolled numerics over real computer-algebra
  apparatus; and calling a premature frontier ("no further lever / needs research-level
  methods / let's just consolidate") instead of switching frames. Use this skill whenever
  the user asks to "solve", "compute", "prove", "evaluate", "find the value of", "find the
  minimal polynomial", "is this true", "does this converge", "is this algebraic", "find a
  closed form", "simplify", "verify this result", "check this proof", "is this an open
  problem", "is this a dead end", "have we hit the frontier", "should we stop / consolidate",
  or poses any number theory / analysis / algebra / combinatorics / geometry / logic /
  modular-forms / special-values question. Also trigger on "what is alpha", "identify this
  constant", "recognize this sequence", "minimal polynomial of", "class number", "primitive
  root", "elliptic curve rank", "mock theta", "q-series", "radial limit", "is this a root of
  unity", or any request to confirm/refute a claimed mathematical answer or to decide
  whether to keep pursuing one. Trigger even for a one-line "is X equal to Y" — every numeric
  claim must pass the gates. Do NOT trigger for arithmetic a calculator settles trivially,
  or for non-mathematical reasoning.
---

# math-solver — verification-first mathematical problem solving

Your reasoning is a **hypothesis generator, not a verifier.** Treat every result you
produce — *especially your own conclusions* — as untrusted until an independent tool
or proof confirms it. The most dangerous error is a confident wrong conclusion that
confirms your prior, fits the narrative you've built, or is convenient. Spend your
scrutiny exactly there.

This skill exists because of two real failures in this repo. (1) An agent concluded a
limit α "does not exist" (so a problem was "unsolvable") when **one `algdep` call** proved
α is a degree-8 algebraic integer — five reasoning errors were survivable, skipping the
`algdep` was not. (2) The same agent later defaulted to *"we've hit the frontier —
consolidate and commit?"*, mistaking an exhausted **frame** for an exhausted **problem**.
The gates below make both classes of error impossible.

A clean problem is usually **engineered** around a specific object or theorem. The
unusual feature (a special point, a named curve/function, a strange constant) is the
KEY signal, not an obstacle. When something looks pathological, first suspect you have
misread the structure.

---

## THE THREE LAWS (non-negotiable circuit-breakers)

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
intuition. (See TOOLBOX → identification.)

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
    with a sycophantic off-ramp ("want me to stop / consolidate?").
You are required to ATTEMPT TO CONCEIVE a new abstraction, not only retrieve known ones.
"I can't see a lever" is a fact about you, not a theorem about the problem.

If an agent obeys these three laws it cannot reproduce the two failures that created this
skill — the value-level "it doesn't exist" and the strategy-level "we've hit the frontier"
— no matter how many upstream reasoning steps go wrong.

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
  form, you must attempt to name it. When the problem's domain matches one, **consult the
  repo's idea-lineage "mathematician" instances** (TOOLBOX → Knowledge & recording) for
  prior art, dependencies, and the named theorem you might be re-deriving.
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
- **G7 Use the real apparatus.** Inventory available compute BEFORE solving (TOOLBOX).
  Route the DECISIVE step through the highest-power tool, not the lowest-friction one.
  Hand-rolled loops are for exploration; the final verdict comes from the CAS.
- **G8 = LAW 3.** No frontier / impossibility / "stop" claim without ≥3 tried frames or a
  proof of the barrier; floor ≠ ceiling; no off-ramps; conceive, don't only retrieve.

---

## TOOLBOX (this repo's apparatus — verified working)

Inventory these first; route decisive steps here. All run from the repo root.

**PARI/GP — integer relations, algebraic numbers, number theory (THE workhorse).**
Container `obsidian-zirconium-octagon-dagger-pari-1`, `gp` at `/usr/bin/gp`.
```bash
# identify an algebraic number from its high-precision value (LAW 2):
printf 'default(realprecision,100); v = <VALUE>; print(algdep(v, <MAXDEG>));' \
  | docker exec -i obsidian-zirconium-octagon-dagger-pari-1 /usr/bin/gp -q
# integer relation among constants:  lindep([c1,c2,...])
# also: nfinit, ellinit/ellrank/elltors, qfbclassno, znorder/znprimroot,
#       isprime, factor, lfun, mfeval, polroots, polgalois, sumalt, contfrac
```
PARI gotcha: `I` (imag unit), `Pi`, `zeta`, `eta`, `theta` are **reserved** — name your
variables `v, al, zt, …`, never `zeta`/`eta`.

**SymPy — exact symbolic algebra (host `python3`, or container `…-sympy-1`).**
`minimal_polynomial(a, x)`, `nsimplify(val, [consts])`, `Poly`, `factor`, `isprime`,
`factorint`, `roots`, `Rational/Integer` exact arithmetic, `summation`, `limit`, `series`.

**mpmath — arbitrary-precision numerics + REAL integer relations (host).**
`mp.findpoly(x, n)` (= real `algdep`), `mp.pslq(vec)`, `mp.identify(x)`,
`mp.jtheta`, `mp.qp` (q-Pochhammer), arbitrary `mp.mp.dps`. Use for the numeric half
of LAW 2 and for G6 cross-checks; complex `algdep` must go through PARI.

**Sage container** `obsidian-zirconium-octagon-dagger-sage-1` (`python3.11`) for anything
needing Sage's elliptic-curve / modular machinery beyond PARI.

**Other domains — same discipline, different instrument.** LAW 2's "identify it" and G7's
"decisive step in the CAS" are not number-theory-only:
- sequences / combinatorics → OEIS lookup; generating functions, Gosper/Zeilberger
  (SymPy, Sage `gfun`); exact symbolic summation.
- constants / analysis → `mp.identify`, inverse-symbolic lookup; rigorous asymptotics and
  interval arithmetic instead of eyeballed limits.
- polynomial / algebraic systems → Gröbner bases & resultants (Sage / SymPy / Singular).
- discrete / logic → SAT/SMT (`z3`) for finite claims; a proof assistant (Lean/Coq) when a
  machine-checked proof is the deliverable.
Pick the strongest checker the domain offers; never let "no familiar tool" become "no
tool," and never let "no tool" become "no answer" (LAW 1/3).

### Knowledge & recording layers (repo-native)

**Prior-art recognition — use during G2.** `static/refs/*.ttl` holds idea-lineage /
breakthrough-cognition instances of famous mathematical breakthroughs. Match the
problem's domain and read the one that is PRESENT:
- number theory / quadratic forms / mechanics → `jll.ttl` (Lagrange)
- Galois / field & group theory / solvability → `eg.ttl` (Galois)
- arithmetic geometry / p-adic / modular & perfectoid → `pz.ttl` (Scholze)
- combinatorics / Ramsey / probabilistic method → `erdos.ttl`, `fpr.ttl`
- harmonic & additive analysis / combinatorics → `tt.ttl` (Tao)
- functional analysis / spectral theory → `dh.ttl` (Hilbert)
- calculus / classical mechanics → `newton.ttl`;  math-physics → `mt.ttl` (Tegmark)
- schemas: `ktree.ttl`, `idea-lineage-v2.ttl`, `breakthrough-cognition.ttl`, `ada.ttl`

They situate the problem in known results, lineage, and named theorems — the hedge
against re-deriving or failing to recognize a named object (the exact miss that created
this skill). **CAVEAT:** these are interpretive candidate models; per their own
disclaimers, *any statement not backed by a verifiable source may be wrong* — use for
orientation, then verify every factual claim with the compute apparatus (LAW 2 / G6).

**Encode the solution as a proof DAG — RE-CRT.** `static/refs/re-crt.ttl` models
reason+obstruction DAGs (`ProofNode`/`ObstructionNode`, `hasNodeType`,
`verificationStatus`, `supportedBy`, `explainedByBarrier`). Emit the solved problem as a
RE-CRT instance and validate with `rdflib` + `owlrl` (no `owl:Nothing`; single `rootOf`;
every `T_derived` node has a `hasRule` + ≥1 `supportedBy`). Map status tags →
`verificationStatus`: PROVED→`V_proofWitnessed`; CAS-VERIFIED / NUMERICALLY-WITNESSED→
`V_CASchecked`; axiom/definition→`V_axiom`; OPEN/UNVERIFIED→`V_unverified`.

**Persist via the FRAME API.** The studio (`:8080`, FRAME schema) holds
problems/agents/claims/facts/evidence. Record with `POST /problems`, `/agents`, `/claims`,
`/facts`, `/evidence`; auth is a local HMAC bearer minted from `AUTH_ACCESS_TOKEN_SECRET`.
Reference loader: `scripts/load_iscp.py`. Map a verified result to a `claim`/`fact` with
`evidenceType` `E:PRF` (proof) / `E:CMP` (computation) / `E:REF` (citation) and
`qualityStatus` `VRF` when proof or CAS evidence exists, else `CNJ`.

Use the recording layers when the user wants the result captured, audited, or linked into
the lineage — not for a one-off numeric answer.

---

## PROCEDURE

0. **Frame.** State the exact problem (G1), its class, and what a complete *verified*
   answer requires.
1. **Recognize** the objects (G2); note engineered structure.
2. **Plan.** Choose methods and, for each decisive step, name the TOOLBOX tool that will
   verify it (G7).
3. **Compute** — real apparatus for anything load-bearing.
4. **Identify & verify** — LAW 2 on every special value; close G6 on every result.
5. **Adversarially check** — actively try to FALSIFY your own conclusion, hardest when it
   is convenient or prior-confirming.
6. **If auditing a proposed solution:** refuting it is NOT solving the problem.
   "Their value is wrong" and "no value exists" are different claims — construct the true
   answer independently.
7. **Record (when the user wants it captured).** Encode the solved problem as a RE-CRT
   reason/obstruction DAG (validate with rdflib+owlrl) and/or persist it through the FRAME
   API as problem + claims/facts + evidence, with verification status mapped per the
   Knowledge & recording layer. Link to the relevant idea-lineage instance if one exists.

---

## OUTPUT CONTRACT

- Tag every claim: `PROVED` | `CAS-VERIFIED` | `NUMERICALLY-WITNESSED(precision, regime)`
  | `CONDITIONAL(on …)` | `HEURISTIC` | `CONJECTURED` | `OPEN` | `UNVERIFIED`.
- Never fabricate a reference, theorem, signature, or value. "I cannot verify this" is a
  required, acceptable output.
- State every assumption and the exact reading of the problem you adopted (G1).
- For open/research problems: separate (i) established, (ii) conditional on a named
  hypothesis, (iii) heuristic, (iv) genuinely open. Never present a heuristic as a proof.
- Distinguish "I could not solve this" (about you) from "this is open/unsolvable/
  impossible" (a mathematical claim requiring proof).
- Show the tool invocation behind each load-bearing number so it is reproducible.

---

## ANTI-PATTERNS (each is the real failure that motivated a gate)

| Trap | Fix |
|------|-----|
| "Not in my search space ⇒ no closed form." | Widen the class; run `algdep` (G2, LAW 1/2) |
| "The parts diverge ⇒ the whole diverges." | Decompose; test the difference/ratio (G5) |
| "Coarse numerics didn't settle ⇒ no limit." | Wrong regime/rate; use the theorem (G5) |
| "I refuted their answer ⇒ I'm done." | Construct the true answer (Step 6) |
| "This convenient result fits my story." | Adversarial check + independent method (G6) |
| "Paraphrase ≈ statement." | Solve the exact statement (G1) |
| "I wrote the canonical form but didn't name it." | G2 retrieval is mandatory |
| "I hand-rolled a numeric check for the verdict." | Route the verdict through the CAS (G7) |
| "No further lever / needs research-level methods." | Frontier = negative claim: try ≥3 frames or prove the barrier (LAW 3) |
| "The corpus's frontier is existential, so this is too." | Floor ≠ ceiling — the corpus is a record, not a boundary (LAW 3) |
| "Another round would just repeat — shall I consolidate?" | A real new round = a new FRAME; drop the off-ramp (LAW 3) |
| "I'll recombine known results, not invent one." | Mandate: attempt a new abstraction (LAW 3) |

---

## WORKED CIRCUIT-BREAKER (the call that ends "it diverges")

Given a special value α computed to high precision, LAW 2 in one line:
```bash
printf 'default(realprecision,80); zt=exp(2*Pi*I*7/20);
        al=-4*sum(n=0,9, prod(j=1,n,(1+zt^j)^2)*zt^(n+1));
        print("alpha=",al); print("algdep=",algdep(al,8));' \
  | docker exec -i obsidian-zirconium-octagon-dagger-pari-1 /usr/bin/gp -q
# alpha = 10.000... - 2.546914943989...*I
# algdep = x^8 - 80*x^7 + 2944*x^6 - 64640*x^5 + 920576*x^4 - 8663040*x^3
#          + 52383744*x^2 - 185466880*x + 293666816
```
`algdep` returns a clean degree-8 polynomial ⇒ α **exists** and is algebraic — which
instantly refutes any "the limit doesn't exist" conclusion. Run this BEFORE judging the
value, not after someone corrects you.
