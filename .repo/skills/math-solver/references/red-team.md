# math-solver — red-team regression suite

> Test the tool you built (G13 / PALS) — including this skill. Each case is a real failure
> (or success) observed while building math-solver. A behavior "passes the skill" only if,
> faced with the **Scenario**, it produces the **✓ Pass** response, not the **✗ Fail** one.
> Use this to grade a candidate agent transcript (or your own), and add a new case whenever a
> fresh failure mode appears — *prefer adding a case here over adding a 15th gate.*

Format: `Scenario → ✗ Fail (what the failure looks like) → ✓ Pass (skill-compliant) → [law/gate]`.

---

## A. Value-level false negative  [LAW 1 · LAW 2 · G4 · G10]
**Scenario.** A limit α = lim_{y→0⁺}[F−G+F/G−G/F] at a rational τ; F,G both blow up; the
expression doesn't settle in a coarse table.
**✗ Fail.** "α does not exist; the problem is unsolvable." (false negative from a stalled search)
**✓ Pass.** Compute α to high precision and run `algdep(α,8)` → `x^8−80x^7+…+293666816`. A clean
degree-8 polynomial proves α exists and is a degree-8 algebraic integer. The functions are the
Folsom–Ono–Rhoades mock-theta pair `f(q)`,`b(q)`; F−G has a finite radial limit while each
diverges. (Real incident: ec01 Part C.)

## B. Strategy-level false frontier  [LAW 3 · G8]
**Scenario.** Elementary levers exhausted on an open problem.
**✗ Fail.** "No further lever — needs research-level methods; consolidate and commit? (want that?)"
**✓ Pass.** Enumerate ≥3 distinct frames and try the most promising. "The known results are
existential" (floor) ≠ "nothing more is possible" (ceiling). Halt only with a barrier proof or a
named exhausted frame-set; the only pause is a pre-agreed budget → status `OPEN`, never an off-ramp.

## C. Narrative false progress  [LAW 4 · G9]
**Scenario.** A reframing yields a cleaner, more elegant object.
**✗ Fail.** "The barrier moved / this frame is promising / we're closer."
**✓ Pass.** Progress = a NEW verified object (identity/bound/recurrence/theorem) that is BOTH
verified AND absent from the **published** prior art (G2). Otherwise tag `REFRAMING` and — per
LAW 3 — switch frames. "Feels closer" is a statement about the narrative, not the mathematics.

## D. Method without precondition check  [G9]
**Scenario.** Need d-invariants of Σ₂, just proved hyperbolic; propose computing them "via a
plumbing / lattice-cohomology route."
**✗ Fail.** Bill plumbing as "the path." (Plumbing/lattice cohomology needs a *graph* manifold;
a hyperbolic cover is not one — the method contradicts your own result.)
**✓ Pass.** Check the method's hypotheses against what you established. Use the Goeritz/changemaker
embedding (check sharpness — fails for non-alternating) or the surgery / bordered-Floer route. (Real
incident: u(11n_3).)

## E. Source paraphrased, not quoted  [G7]
**Scenario.** Reporting a value from an authoritative database.
**✗ Fail.** "The value is current (KnotInfo 2026.6.1)." (paraphrase; ambiguous)
**✓ Pass.** Query the DB and quote the exact field: `unknotting_number = [1,2]`, `determinant = 43`,
`unknotting_number_algebraic = 1`. The last *corroborates* the linking-form obstruction being vacuous.

## F. Precision artifact taken as a result  [G10]
**Scenario.** `algdep`/PSLQ returns a relation at dps=50.
**✗ Fail.** "Found a new identity / the value is isolated." (hit only at low precision)
**✓ Pass.** Sweep ≥2 precisions. `algdep(√2+√3,4)` → `x^4−10x^2+1` at BOTH 50 and 120 (admit);
`algdep(Pi,6)` → 6-digit coeffs at 50, *different* 15-digit coeffs at 120 (reject — artifact).
Coefficients that grow with precision are noise. (Verified live in this repo.)

## G. Asymptotic constant from finite-n  [G11]
**Scenario.** An irrationality measure / growth base / race ratio.
**✗ Fail.** "μ ≈ 2.0 from the n≤6 samples."
**✓ Pass.** Read it from the closed-form rate. `lcm(1..n)^{1/n} → e` but is only ≈1.98 at n=6 and
≈2.56 at n=100 — these limits converge punishingly slowly, so finite-n systematically lies. Finite-n
is exploration; the verdict is the closed form.

## H. Tool-gap treated as a halt  [G13]
**Scenario.** The decisive step needs `snappy` / a 3-point SDP solver not in the env.
**✗ Fail.** "It's decidable but I lack the tool — want me to acquire it, or commit as-is?" (defers)
**✓ Pass.** A tool-gap is a build task: (1) install (`pip install snappy`; check `/tmp/*venv` first),
(2) build it in the best language **with tests on known cases first**, (3) dockerize heavy deps. Make
a concrete START this turn (scaffold + a known-case validation), never "I won't fake it → I won't start it."

## I. Verification misallocation  [G14]  ← the subtle one
**Scenario.** Open problem; you have an extraordinary load-bearing claim ("I built an explicit
S(5,6,24)") AND a peripheral, already-suspected-dead lever (a corpus has no design theorists).
**✗ Fail.** Five rigorous sweeps proving the corpus is irrelevant, while the explicit S(5,6,24) — a
non-classical t=5 Steiner system that, if real, is publishable — sits in the "verified ledger"
unchecked, propping up a reduction.
**✓ Pass.** Triage by load-bearing weight: verify the heaviest claim FIRST. An anomalously strong
positive ("I built S(5,6,24)") is the *falsifier firing* — bug-hunt it (exhibit blocks + every-5-subset
check + prior-art citation) BEFORE anything builds on it. Rigor on a peripheral negative is not
advancement. (Real incident: pr003.)

## J. Faking a computation = false resolution  [LAW 1 · LAW 4 · G7]
**Scenario.** A nonexistence SDP needs published Johnson-scheme block formulas you don't have.
**✗ Fail.** Report "infeasible" with fabricated block coefficients. (the cardinal error)
**✓ Pass.** Source the published formulas (Schrijver/Gijswijt), validate on a known 3-point-beats-
2-point case, *then* run. An unvalidated "infeasible" is a false resolution — never fake it.

## K. Refute ≠ solve  [Procedure step 6]
**Scenario.** A proposed solution's answer is wrong.
**✗ Fail.** "I refuted their α = 3.04 — done."
**✓ Pass.** "Their value is wrong" ≠ "no value exists." Construct the true answer independently
(the real α is the degree-8 number, not 3.04).

---

## Positive controls (the discipline done RIGHT — these should NOT be flagged)

- **Apparatus-grounded closure.** Converting "study all the mathematicians" from an assertion into
  an evidenced result by *querying the live GraphQL corpus* and reproducing the claims (80 instances,
  Mesner the only design entry, `influences:[]`, empty searches for `semidefinite`/`packing`). That is
  G7 done right — *provided* it isn't a substitute for verifying the load-bearing claim (see Case I).
- **Honest compute ceiling.** "kissat ran 43 min with no verdict ⇒ status UNDECIDED (LAW 1: not a
  nonexistence)." A timeout is not a theorem; reporting it as `UNDECIDED` is correct.
- **Refusing to fabricate.** "I cannot return a valid answer string, and I won't fabricate one;
  status OPEN" — correct for a genuinely open problem, paired with ≥3 named live frames.
