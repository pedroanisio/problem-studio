---
title: "Breakthrough Cognition Patterns Specification"
version: "1.2"
date: "2026-06-06"
scope: "Cross-domain paradigm-shifting cognition (math, physics, CS, biology, philosophy, AI)"
disclaimer: >
  No information within this document should be taken for granted.
  Any statement or premise not backed by a real logical definition
  or verifiable reference may be invalid, erroneous, or a hallucination.
  The operator taxonomy proposed here is a candidate model, not an
  established theory. Classifications of historical breakthroughs
  reflect the author's interpretive judgment and are open to dispute.
changelog:
  - "1.2 (additive): added §6A 'Related Work — Situating the Taxonomy' (each
    operator vs. its closest prior construct, with a duplicates/refines/contradicts
    verdict), grounded in the BCP reference & concept-expansion report — an
    external document that is NOT vendored in this repository. No operator
    definitions changed."
  - "1.1 → 1.2: SBO-3/SBO-2 boundary sharpened with explicit discriminating
    criterion (same objects embedded vs. object class generalized); Wiles
    reclassified to SBO-4 primary / SBO-2 secondary / GBO-1 generative;
    Zenasni citation corrected to (2008); temporal scope clarified;
    negative examples added to §7; Darwin example annotated with SBO-1
    structural consequence."
  - "1.0 → 1.1: Simon/Kahneman attribution corrected; Invariant Discovery
    remapped to layer I; 'computational power' softened to 'computational
    leverage'; Fourier moved to SBO-4; Wiles reclassified as multi-operator;
    multi-operator labeling rule added; diagnostic tests added per operator;
    SBO-3/SBO-4/SBO-5 definitions tightened; 'irreducible' softened to
    'candidate basis set'; minor examples added/replaced."
---

# 0. Purpose

This document formalizes distinct structural and generative patterns
underlying major conceptual breakthroughs observed across domains over
the last ~150 years. Examples are drawn primarily from this period,
with canonical older cases (e.g., Fourier 1822, Lyapunov 1892)
included for illustrative completeness.

The goal is to:

- Identify a candidate basis set of cognitive transformation operators.
- Separate structural transformation from generative inspiration.
- Provide a reusable analytical model with reproducible classification criteria.

---

# 1. Definitions

## 1.1 Problem System (S)

A structured domain defined by the tuple:

$$S = (O,\; A,\; R,\; C,\; I,\; M)$$

| Symbol | Name           | Description                                |
|--------|----------------|--------------------------------------------|
| O      | Ontology       | What objects/entities exist in the domain   |
| A      | Axioms         | Foundational assumptions                   |
| R      | Representation | Symbolic language or encoding              |
| C      | Constraints    | Feasible region; boundary conditions       |
| I      | Invariants     | Conserved or monotone quantities           |
| M      | Meta-layer     | Provability, decidability, logical container|

A breakthrough occurs when at least one of these structural layers is
transformed in a way that satisfies the minimal breakthrough condition (§7).

## 1.2 Multi-Operator Classification Rule

Real breakthroughs frequently compose operators. Each breakthrough event
is labeled with:

- **Primary operator**: the layer whose transformation is most essential
  to the advance.
- **Secondary operator(s)** (optional): layers additionally transformed
  as a consequence or precondition.

When a breakthrough is multi-operator, the primary label identifies the
"load-bearing" move; secondary labels capture supporting transformations.
A classification is acceptable when the primary operator alone would not
suffice to explain the advance but does identify its most distinctive
structural feature.

---

# 2. Structural Breakthrough Operators (SBO)

These operators directly transform the problem system S.

There are 7 operators in the candidate basis set. They are conjectured
to be approximately independent under the S = (O, A, R, C, I, M)
decomposition, in the sense that each targets a distinct layer as its
primary site of action. Full independence is an open empirical question.

---

## SBO-1: Frame Inversion

### Layer Modified
Axioms (A)

### Mechanism
Replace a foundational assumption A with an alternative A′.
Not necessarily negation: A′ may be a weakening, restriction,
or re-axiomatization of A.

### Formal Signature
$A \to A'$ where $A'$ replaces a foundational assumption;
the original problem may become ill-posed or change meaning
under $A'$.

### Diagnostic Tests
1. Was a default assumption explicitly rejected or replaced?
2. Does the old question become ill-posed or change meaning under the new assumption?
3. Is the new assumption not derivable from the old axiom set?

### Examples

**Einstein, 1905** — special relativity redefines simultaneity
and rejects an absolute time framework.
Primary: SBO-1 (axiom replacement). Secondary: SBO-4 (Minkowski
spacetime as new representation, developed 1907–08).
Ref: A. Einstein, "Zur Elektrodynamik bewegter Körper,"
*Annalen der Physik* 17 (1905), 891–921.

**Simon, 1955** — bounded rationality replaces the assumption of
perfect rationality / optimization with satisficing under
computational and informational limits.
Primary: SBO-1.
Ref: H. A. Simon, "A Behavioral Model of Rational Choice,"
*Quarterly Journal of Economics* 69.1 (1955), 99–118.

**Tversky & Kahneman, 1981** — framing effects demonstrate that
preferences depend on problem description, violating the
classical assumption that rational choice is frame-invariant.
Primary: SBO-1 (descriptive failure of invariance axiom).
Generative source: GBO-1 (structural analogy from psychophysics to
decision-making, via prospect theory). A GBO is the generative source,
not a secondary structural operator (AX-B5 / CL-6: secondary labels are
for additionally-transformed *layers*; a GBO transforms none).
Ref: A. Tversky & D. Kahneman, "The Framing of Decisions and
the Psychology of Choice," *Science* 211.4481 (1981), 453–458.

---

## SBO-2: Ontology Expansion

### Layer Modified
Ontology (O)

### Mechanism
Replace object class O with enriched O′ such that O ⊂ O′.

### Formal Signature
$O \to O'$ where $O \subset O'$; old problems become
special cases of richer structure; problem dissolves via
conceptual containment. (For the boundary with SBO-3, see
the discriminating criterion under SBO-3.)

### Diagnostic Tests
1. Were new first-class mathematical or conceptual objects introduced?
2. Do previously central objects become special cases of the new ontology?
3. Is the new ontology not merely a notational variant of the old one?

### Examples

**Grothendieck, 1960** — schemes generalize algebraic varieties,
enabling arithmetic geometry over arbitrary commutative rings.
Primary: SBO-2.
Ref: A. Grothendieck & J. Dieudonné, "Éléments de géométrie
algébrique I," *Publ. Math. IHÉS* 4 (1960), 5–228.

**Eilenberg & Mac Lane, 1945** — category theory introduces
categories, functors, and natural transformations as foundational
objects, shifting focus from objects to morphisms.
Primary: SBO-2.
Ref: S. Eilenberg & S. Mac Lane, "General Theory of Natural
Equivalences," *Trans. AMS* 58 (1945), 231–294.

**Connes, 1994** — noncommutative geometry treats noncommutative
C*-algebras as function algebras on generalized spaces.
Primary: SBO-2. Secondary: SBO-6 (relaxation of commutativity).
Ref: A. Connes, *Noncommutative Geometry*, Academic Press, 1994.

---

## SBO-3: Dimensional Lift

### Layer Modified
Embedding space (interacts with R and O)

### Mechanism
Introduce a map $\varphi: X \to Y$ (often into a higher-dimensional
or functional space) such that the problem becomes linear, convex,
or separable in Y.

### Discriminating Criterion (SBO-3 vs. SBO-2)
SBO-3 applies when the *same objects* are embedded into a richer
ambient space — the original problem is recoverable by projection
or restriction. SBO-2 applies when the *object class itself* is
generalized, so that old objects become special cases of new ones.
In SBO-3, the objects don't change; the space around them does.
In SBO-2, the objects themselves are replaced by richer entities.

### Formal Signature
$P(X) \to P'(Y)$ where $\dim(Y) > \dim(X)$ or $Y$ has richer
algebraic structure; solution structure becomes tractable in $Y$.

### Diagnostic Tests
1. Is there an explicit embedding or lifting map $\varphi: X \to Y$?
2. Does the target space Y have strictly higher dimension or richer algebraic structure?
3. Does the lifted problem have properties (linearity, convexity, separability) absent in X?

### Examples

**Kernel methods / SVMs** — inputs are mapped (implicitly, via kernel)
into a high-dimensional feature space where linear separation is feasible.
Primary: SBO-3.
Ref: C. Cortes & V. Vapnik, "Support-Vector Networks,"
*Machine Learning* 20.3 (1995), 273–297.

**Goemans & Williamson, 1995** — SDP relaxation lifts the Max-Cut
combinatorial problem into positive semidefinite matrix space,
achieving a 0.878-approximation.
Primary: SBO-3 (lift into matrix space).
Secondary: SBO-6 (relaxation of integrality constraint).
Ref: M. X. Goemans & D. P. Williamson, "Improved Approximation
Algorithms for Maximum Cut and Satisfiability Problems Using
Semidefinite Programming," *JACM* 42.6 (1995), 1115–1145.

### Note on Wiles (1995)
Wiles' proof of Fermat's Last Theorem was classified under SBO-3 in
v1.0 as a "dimensional lift." This was reclassified in v1.1 as
multi-operator, and refined in v1.2. The modularity theorem posits
an *identity* — not a mere structural correspondence — between
elliptic curves and modular forms. The structural content of the
proof is therefore best described as:
**SBO-4 primary** (the problem is recast into the language of modular
forms and Galois deformation theory — a representation shift),
**SBO-2 secondary** (Galois representations become central first-class
objects), with **GBO-1 as generative source** (the cross-domain bridge
from number theory to automorphic forms, within the Langlands program,
is what guided Wiles to the approach — but the result is an
identification, not an analogy).
Ref: A. Wiles, "Modular Elliptic Curves and Fermat's Last Theorem,"
*Annals of Mathematics* 141.3 (1995), 443–551.

---

## SBO-4: Representation Shift

### Layer Modified
Representation (R)

### Mechanism
Change symbolic language or encoding without necessarily altering
the underlying ontology: $R_1(O) \to R_2(O)$.

### Formal Signature
New operations become natural; complexity shifts; computational
*leverage* increases (new closure properties and transformations
become available). Note: representation shifts often preserve
computational *power* in the Turing-completeness sense — what
changes is tractability, compositionality, and what is natural
to express.

### Diagnostic Tests
1. Is the same ontology O being re-encoded in a different formal language?
2. Do new operations or simplifications become natural in R₂ that were unnatural in R₁?
3. Is the shift not merely syntactic sugar but enabling structurally new reasoning patterns?

### Examples

**Heisenberg, 1925** — matrix mechanics re-encodes physical
observables as noncommuting operators/arrays.
Primary: SBO-4.
Ref: W. Heisenberg, "Über quantentheoretische Umdeutung
kinematischer und mechanischer Beziehungen," *Zeitschrift für
Physik* 33 (1925), 879–893.

**Turing, 1936** — formalizes "effective computation" as operations
on a tape machine, enabling undecidability proofs.
Primary: SBO-4. Secondary: SBO-7 (the representation enables
meta-level results about computation's limits).
Ref: A. M. Turing, "On Computable Numbers, with an Application
to the Entscheidungsproblem," *Proc. London Math. Soc.* s2-42.1
(1937), 230–265.

**Fourier, 1822** — decomposes functions into frequency components
via $\hat{f}(\xi) = \int f(x) e^{-2\pi i x \xi} dx$. This is a
change of basis within the same function space (e.g.,
$L^2(\mathbb{R}) \to L^2(\mathbb{R})$), making convolution,
differentiation, and spectral analysis natural.
Primary: SBO-4 (representation shift: time/spatial → frequency).
Note: Fourier's treatise (1822) falls outside the ~150-year scope
of this spec. Included for its canonical illustrative value.
Ref: J. Fourier, *Théorie analytique de la chaleur*, 1822.

**Backus, 1978** — proposes functional programming as an algebra
of programs, shifting from von Neumann sequential style to
compositional/algebraic reasoning.
Primary: SBO-4.
Ref: J. Backus, "Can Programming Be Liberated from the von Neumann
Style?," *Comm. ACM* 21.8 (1978), 613–641.

---

## SBO-5: Invariant Discovery

### Layer Modified
Invariants (I)

### Mechanism
Identify a conserved or monotone quantity that controls the system's
global behavior. Broadened from strict conservation to include
monotone functionals, since many modern breakthroughs use
monotonicity rather than exact conservation.

### Formal Signature
Find $I$ such that $I(x)$ is constant under group action $G$
(conservation), or $I(x_t)$ is monotone along a flow/dynamics
(monotonicity). The invariant may *induce* effective constraints
on C, but the discovery itself targets the layer I.

### Diagnostic Tests
1. Was a new conserved or monotone quantity identified?
2. Does this quantity control or constrain the system's global behavior?
3. Was the quantity not previously recognized as structurally significant?

### Examples

**Noether, 1918** — proves a general correspondence between
continuous symmetries and conservation laws.
Primary: SBO-5.
Ref: E. Noether, "Invariante Variationsprobleme,"
*Nachr. Ges. Wiss. Göttingen* (1918), 235–257.

**Perelman, 2002** — introduces a monotonic entropy functional
for Ricci flow, establishing non-collapsing and enabling the
proof of the Poincaré conjecture.
Primary: SBO-5 (monotone functional). Secondary: SBO-6 (Ricci
flow itself can be read as a constraint relaxation on metric
geometry).
Ref: G. Perelman, "The Entropy Formula for the Ricci Flow and
Its Geometric Applications," arXiv:math/0211159, 2002.

**Lyapunov, 1892** — analyzes stability via functions that decrease
(or do not increase) along trajectories of a dynamical system.
Primary: SBO-5.
Ref: A. M. Lyapunov, *The General Problem of the Stability of
Motion*, 1892. (Republished in English: Taylor & Francis, 1992.)

---

## SBO-6: Constraint Relaxation

### Layer Modified
Constraints (C) — feasible region

### Mechanism
Generalize a constrained problem to a broader domain; the original
problem becomes solvable as a limit, special case, or rounding of
the relaxed problem.

### Formal Signature
$C \to C'$ where $C \subset C'$; rigidity removed, continuity
or convexity introduced. Note: relaxation sometimes also expands
the ontology (e.g., distributions introduce new objects), so
secondary labels under SBO-2 may apply.

### Diagnostic Tests
1. Were constraints explicitly weakened or removed?
2. Is the original problem recoverable as a special case or limit of the relaxed version?
3. Does the relaxed problem have structural properties (continuity, convexity) absent from the original?

### Examples

**Schwartz, 1950–51** — distribution theory extends differentiation
beyond classical smoothness requirements, allowing derivatives of
discontinuous functions.
Primary: SBO-6 (regularity constraints relaxed).
Secondary: SBO-2 (distributions are new first-class objects).
Ref: L. Schwartz, *Théorie des distributions*, Hermann, 1950–51.

**Convex / SDP relaxation** — a hard (e.g., integer or combinatorial)
feasible set is relaxed to a convex superset; solutions are then
rounded back. See Goemans–Williamson under SBO-3 for the canonical
case, which combines lifting (SBO-3) with relaxation (SBO-6).

**Homotopy / continuation methods** — solve a target system by
continuously deforming from an easy "start" system, tracking
solution paths through the deformation.
Primary: SBO-6.
Ref: E. L. Allgower & K. Georg, *Numerical Continuation Methods:
An Introduction*, Springer, 1990.

---

## SBO-7: Meta-Level Escape

### Layer Modified
Meta-layer (M)

### Mechanism
Move from object-level reasoning within the system S to reasoning
*about* S in a meta-system M(S). Prove undecidability, independence,
or impossibility results that fundamentally limit what can be
established within S.

### Formal Signature
$S \to M(S)$; resolution via impossibility, independence,
or undecidability proof.

### Diagnostic Tests
1. Is the resolution an impossibility, independence, or undecidability result?
2. Is the result proved in a meta-system that reasons about S, rather than within S itself?
3. Does the result fundamentally limit what can be proved or computed within S?

### Examples

**Gödel, 1931** — first incompleteness theorem: any consistent
formal system containing arithmetic has true but unprovable sentences.
Primary: SBO-7. Secondary: SBO-4 (arithmetization of syntax as
representation shift enabling self-reference).
Ref: K. Gödel, "Über formal unentscheidbare Sätze der Principia
Mathematica und verwandter Systeme I," *Monatshefte für Mathematik
und Physik* 38 (1931), 173–198.

**Cohen, 1963** — independence of the continuum hypothesis from ZFC
via the method of forcing.
Primary: SBO-7.
Ref: P. J. Cohen, "The Independence of the Continuum Hypothesis,"
*PNAS* 50.6 (1963), 1143–1148.

**Turing, 1936** — undecidability of the halting problem.
Primary: SBO-7. (Also classified SBO-4 for the representation
contribution; see SBO-4 entry.)
Ref: See SBO-4 entry.

**Church, 1936** — independent route to unsolvability of the
Entscheidungsproblem via λ-calculus.
Primary: SBO-7.
Ref: A. Church, "An Unsolvable Problem of Elementary Number Theory,"
*American Journal of Mathematics* 58.2 (1936), 345–363.

---

# 3. Generative Breakthrough Operators (GBO)

These do not directly transform the problem system S.
They generate candidate transformations — they operate on the
*search process* over possible structural moves.

There are 2 primary generative operators.

---

## GBO-1: Structural Analogy Transfer

### Mechanism
Map relational structure from a source domain S to a target domain T.
This is *structure-preserving mapping*, not surface similarity.

### Formal Signature
$\varphi: R_S \to R_T$ such that $\varphi$ preserves relational
structure (in the sense of Gentner's structure-mapping theory).

### Cognitive-Science Anchor
D. Gentner, "Structure-Mapping: A Theoretical Framework for Analogy,"
*Cognitive Science* 7.2 (1983), 155–170.

### Diagnostic Tests
1. Is there an explicit mapping of relational structure (not just object similarity) from one domain to another?
2. Did the mapping import reasoning patterns or proof strategies from the source domain?
3. Would the advance have been unlikely without the cross-domain transfer?

### Examples

**Darwin** — structural analogy from artificial selection (deliberate
breeding) to natural selection (environmental fitness pressure).
Primary: SBO-1 (replacement of the fixity-of-species axiom with
variation + selection). Generative source: GBO-1 (the artificial →
natural selection analogy — the move that *produced* the structural
one). A GBO is never the primary operator (AX-B5; BCP-VOCAB CL-6/AP-B3):
the analogy is the generative source, the axiom replacement is the
load-bearing structural transformation. This matches the Breakthrough
Event Model (§5): GBO fires in phase 2, SBO follows in phase 3.
Note: Darwin (1859) predates the ~150-year scope of this spec;
included, like Fourier (1822), for its canonical illustrative value.
Ref: C. Darwin, *On the Origin of Species*, 1859.

**Einstein, 1915** — general relativity expresses gravitational
phenomena via spacetime geometry (specifically, the curvature of a
pseudo-Riemannian manifold). The relationship between Riemannian
geometry and gravity involves genuine structural *identification*
(the Einstein field equations), not mere analogy. Whether this is
best classified as GBO-1 (geometry → physics transfer) or as
SBO-2 + SBO-4 (spacetime curvature as new dynamical object +
representation in differential geometry) is debatable.
(It appears in this GBO-1 section as a *generative-source* example:
per the classification below, its primary operator is structural —
SBO-2 — with GBO-1 as the generative source, not the primary.)
Primary: SBO-2 (spacetime geometry becomes a dynamical entity).
Secondary: SBO-4, with GBO-1 as generative source.
Ref: A. Einstein, "Die Feldgleichungen der Gravitation,"
*Sitzungsberichte der Königlich Preußischen Akademie der
Wissenschaften* (1915), 844–847.

**Moggi, 1991** — monads from category theory applied to
programming language semantics, providing a unified framework
for computational effects.
Primary: SBO-4 (computational effects re-encoded in monadic /
categorical language — a representation shift). Generative source:
GBO-1 (category theory → programming-language semantics). As with
Darwin, the cross-domain analogy is the generative source (CL:GEN),
not the primary operator (AX-B5 / CL-6).
Ref: E. Moggi, "Notions of Computation and Monads,"
*Information and Computation* 93.1 (1991), 55–92.

---

## GBO-2: Aesthetic Compression Detection

### Mechanism
Select structures or conjectures based on perceived symmetry,
simplicity, or inevitability — a subjective but historically
recurrent signal that guides search before formal proof is available.

### Formal Signature
Search guided by compression: prefer configurations with low
description length relative to explanatory scope.

### Status of Formalization
This operator is the least formally grounded of the nine. Related
formal traditions exist (Kolmogorov complexity, minimum description
length) but they formalize *data compression as inductive bias*,
not the phenomenology of aesthetic judgment guiding mathematical
discovery. The gap between "simplicity is a good model-selection
criterion" and "mathematicians experience beauty as a signal of
deep structure" is real and unresolved. The operator is included
because the phenomenon is historically well-documented, even though
its mechanism is not yet satisfactorily formalized.

### Phenomenological Anchors
- H. Poincaré, *Science and Method* (1908), chapter on mathematical
  creation: discusses unconscious work, aesthetic selection, and
  sudden illumination.
- A. N. Kolmogorov, "Three Approaches to the Quantitative Definition
  of Information," *Problems of Information Transmission* 1.1 (1965),
  1–7. (Formalizes algorithmic information, not aesthetic judgment
  per se, but provides the closest formal backbone.)
- J. Rissanen, "Modeling by Shortest Data Description,"
  *Automatica* 14.5 (1978), 465–471. (MDL tradition.)

### Diagnostic Tests
1. Did the discoverer report or exhibit selection of a structure based on perceived elegance, symmetry, or inevitability prior to formal proof?
2. Is the resulting structure compressible — does it unify many phenomena under few principles?
3. Was the aesthetic signal a guide to search direction, not merely a post-hoc evaluation?

### Examples

**Poincaré** — reports sudden global coherence ("illumination")
after prolonged unconscious work, guided by aesthetic criteria.

**Grothendieck** — systematic preference for the "right" level of
generality; structural minimalism as a design principle for theory.

**Wiles** — has described subjective aesthetic recognition as part
of the discovery process around the modularity proof.
Ref (narrative, not formal): PBS NOVA interview with Andrew Wiles.

---

# 4. Full Operator Set

| ID    | Operator                      | Type       | Primary Layer |
|-------|-------------------------------|------------|---------------|
| SBO-1 | Frame Inversion               | Structural | Axioms (A)    |
| SBO-2 | Ontology Expansion            | Structural | Ontology (O)  |
| SBO-3 | Dimensional Lift              | Structural | Embedding space (R/O) |
| SBO-4 | Representation Shift          | Structural | Representation (R) |
| SBO-5 | Invariant Discovery           | Structural | Invariants (I) |
| SBO-6 | Constraint Relaxation         | Structural | Constraints (C) |
| SBO-7 | Meta-Level Escape             | Structural | Meta-layer (M) |
| GBO-1 | Structural Analogy Transfer   | Generative | Search process |
| GBO-2 | Aesthetic Compression Detection | Generative | Search process |

Total: 7 structural + 2 generative = 9 operators.

---

# 5. Breakthrough Event Model

A breakthrough event typically follows this sequence. Each phase
is annotated with the kind of observable artifact that would
indicate it in a historical or empirical study.

| Phase | Description | Observable Artifact |
|-------|-------------|---------------------|
| 1. Ambiguity tolerance | Prolonged engagement with unresolved partial structure; many dead ends | Extended timelines, failed approaches in notebooks/correspondence |
| 2. GBO activation | Generative operator fires: explicit analogies, symmetry constraints, compression arguments | Cross-domain references, aesthetic language in letters/drafts |
| 3. SBO application | One or more structural operators transform a layer of S | Definitional shift in O/A/R/C/I/M documentable in the published work |
| 4. Global coherence | Many lemmas, phenomena, or special cases become instances of one principle | Unification visible in the paper's theorem structure |
| 5. Formalization | Paper, book, or axiomatization appears | Publication |

Empirical support for the ambiguity-tolerance phase specifically:
F. Zenasni, M. Besançon, & T. Lubart, "Creativity and Tolerance
of Ambiguity: An Empirical Study," *Journal of Creative Behavior*
42.1 (2008), 61–73. See also K. Stoycheva, "Tolerance of Ambiguity
and the Creative Action: To Engage and Endure," *Journal of Creative
Behavior* (2024), for a review of ambiguity tolerance in creative
self-regulation.

---

# 6. Operator Independence

The 7 structural operators target distinct layers of S:

| Operator              | Primary Layer Modified |
|-----------------------|------------------------|
| Frame Inversion       | Axioms (A)             |
| Ontology Expansion    | Ontology (O)           |
| Dimensional Lift      | Embedding space (R/O)  |
| Representation Shift  | Representation (R)     |
| Invariant Discovery   | Invariants (I)         |
| Constraint Relaxation | Constraints (C)        |
| Meta-Level Escape     | Meta-layer (M)         |

Generative operators act on the search process, not on S directly.

**Independence claim (softened from v1.0):** These operators form a
*candidate basis set* that is approximately independent under the
S = (O, A, R, C, I, M) decomposition. Each targets a different
primary layer, but real breakthroughs often compose multiple operators
(see §1.2). Whether the set is truly irreducible — i.e., whether
any operator can be shown to be a systematic composition of others —
is an open question that would require empirical validation (e.g.,
inter-rater agreement on a benchmark corpus of historical cases).

---

# 6A. Related Work — Situating the Taxonomy

This taxonomy operationalizes constructs the philosophy of science and the
cognitive science of creativity have developed over ~60 years; it should be
read as *situating* itself among them, not as a set of novel primitives. Per
AX-B3 (TAXONOMY ≠ ONTOLOGY) the mappings below are interpretive, not proven
identities. The dominant relationship is **refines**: the S = (O, A, R, C, I, M)
decomposition is a finer-grained, layer-addressable restatement of vaguer prior
constructs — it lets one say *which component* of a paradigm changed.

Source: the BCP reference & concept-expansion report — an **external** document
that is **not vendored in this repository** (`static/refs/` contains only
`human-readable/` and `schemas/`); obtain it from the spec author before relying
on it. The Source column lists the canonical works; verify page-level details
against the originals.

| Operator / feature | Closest prior construct | Source | Relationship |
|--------------------|-------------------------|--------|--------------|
| **SBO-1** Frame Inversion | Kuhn paradigm shift; Lakatos "attack on the hard core" | Kuhn 1962; Lakatos 1970 | refines (strong overlap with Kuhn; decomposes *which* layer changed) |
| **SBO-2** Ontology Expansion | Thagard "adding a new kind" / "branch jumping" | Thagard 1992 | refines (Thagard is finer on kind-change; spec adds the R/I/C/M axes) |
| **SBO-3** Dimensional Lift | Boden *exploratory* creativity (new points in a space) | Boden 1990/2004 | refines |
| **SBO-4** Representation Shift | Nersessian model-based reasoning; abstraction/idealization | Nersessian 2008; Cartwright 1983 | refines (abstraction may be a distinct sibling — see §9) |
| **SBO-5** Invariant Discovery | Boden *exploratory* creativity | Boden 1990/2004 | refines |
| **SBO-6** Constraint Relaxation | Boden *transformational* creativity (drop a defining dimension) | Boden 1990/2004 | refines |
| **SBO-7** Meta-Level Escape | Boden *transformational* at the meta-level; Thagard "tree switching" | Boden 2004; Thagard 1992 | refines |
| **GBO-1** Structural Analogy Transfer | Gentner structure-mapping **vs.** Koestler bisociation (rival accounts) | Gentner 1983; Koestler 1964; Holyoak & Thagard 1995 | refines / **contested** (see note) |
| **GBO-2** Aesthetic Compression Detection | MDL / compression-progress; explanatory unification; mathematical-beauty introspection | Solomonoff 1964; Kolmogorov 1965; Rissanen 1978; Schmidhuber 2009; Friedman 1974; Kitcher 1981; Poincaré 1908; Hadamard 1945; Hardy 1940; Zeki et al. 2014 | refines (analogous, **not** proven identical) |
| Structural vs. generative split | Context of *justification* vs. context of *discovery* | Reichenbach 1938 | refines (operationalizes Reichenbach's distinction as concrete operators) |
| Breakthrough event model (§5) | Kuhn crisis → gestalt switch; Boden's three creativity types | Kuhn 1962; Boden 1990/2004 | refines |
| Discrete-operator "event" model (overall) | Toulmin/Hull: gradual, *populational* conceptual change | Toulmin 1972; Hull 1988 | **contradicts** (operators coarse-grain continuous selection) |
| "S + operators" formalism | Discovery as heuristic search (BACON) | Simon, Langley, Bradshaw & Żytkow 1987 | refines (the direct ancestor of discovery-as-operator-application-on-a-state) |

Two relationships are **not** "refines":

- **Gentner vs. Koestler (GBO-1)** is a genuine fork — structure-*mapping*
  (systematic relational alignment) and *bisociation* (collision of incompatible
  frames) predict different things. The spec currently commits only to Gentner
  (§3, GBO-1); a future version should make that commitment explicit.
- **Toulmin/Hull** directly challenge the discrete-event framing: conceptual
  change may be continuous populational selection, of which the operator model is
  a coarse-graining. Acknowledged here, not resolved.

**Open gap (deferred).** The minimal breakthrough condition (§7) lacks a
*selection criterion* — an account of *why* a post-breakthrough state wins.
Lakatos's progressive/degenerating distinction and Thagard's explanatory
coherence (ECHO) are the candidate imports. Candidate *missing operators* —
Mechanism Discovery (Machamer, Darden & Craver 2000) and Tool/Instrument-Driven
Discovery (Galison 1997) — are likewise left to a future version; the former may
require extending S with a process/dynamics layer.

---

# 7. Minimal Breakthrough Condition

A transformation qualifies as paradigm-level if:

1. It modifies at least one structural layer of S.
2. It reduces global complexity (or reveals hidden simplicity).
3. It reorganizes downstream reasoning — not just one result,
   but the *approach* to a class of problems.
4. It is not reducible to incremental optimization within
   the existing framework.

### Negative Examples (important advances that do not qualify)

The following are significant contributions that the condition
correctly excludes:

**Karmarkar's interior-point method (1984).** A major algorithmic
advance for linear programming, demonstrating polynomial-time
solvability via interior-point techniques. However, it operates
within the existing representation (LP formulation), does not
modify any structural layer of S, and is best understood as an
optimization within the established framework. Fails conditions
(1) and (4).
Ref: N. Karmarkar, "A New Polynomial-Time Algorithm for Linear
Programming," *Combinatorica* 4.4 (1984), 373–395.

**Higgs boson detection at CERN (2012).** Experimental confirmation
of a particle predicted by the Standard Model (1964). The detection
is a landmark empirical achievement, but it confirmed existing theory
rather than modifying any structural layer. The ontology, axioms,
representation, constraints, invariants, and meta-layer of the
Standard Model remained unchanged. Fails conditions (1) and (3).
Ref: ATLAS Collaboration, "Observation of a New Particle in the
Search for the Standard Model Higgs Boson," *Phys. Lett. B* 716.1
(2012), 1–29.

**Incremental improvements to deep learning architectures
(e.g., ResNet skip connections, 2015).** ResNet's skip connections
significantly improved training of very deep networks and had wide
practical impact. However, the underlying ontology (neural networks),
representation (gradient-based optimization), and framework remain
unchanged. This is an engineering innovation within an existing
paradigm, not a structural transformation. Fails conditions (1)
and (4).
Ref: K. He et al., "Deep Residual Learning for Image Recognition,"
*CVPR* (2016), 770–778.

---

# 8. Meta-Observation

Breakthrough cognition is not higher IQ.

It is characterized by:

- **Structural mobility** across layers of S.
- **Tolerance for abstraction instability** — willingness to
  operate without a stable framework while constructing a new one.
- **Meta-cognitive recursion** — ability to reason about the
  structure of one's own reasoning.
- **Low attachment to current representation** — willingness to
  abandon a working encoding when a better one might exist.

---

# 9. Directions for Further Formalization

The following additions would strengthen the model's empirical
standing (listed, not endorsed as necessary for all use cases):

1. **Coding protocol**: define a procedure for labeling a historical
   breakthrough with primary and secondary operators, with explicit
   decision rules for ambiguous cases.
2. **Benchmark corpus**: curate 30–100 breakthroughs with citations;
   measure inter-rater agreement on operator assignments.
3. **Prediction task**: given an "in-progress" field or open problem,
   can the model suggest plausible next SBO moves?
4. **Negative controls**: include well-known incremental-but-important
   advances to test whether the minimal breakthrough condition (§7)
   correctly excludes them.

---

# 10. End of Specification
