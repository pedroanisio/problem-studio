---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code (experiment-lab)"
  date: "2026-06-07"
---

# Experiment: Does idea-lineage corpus navigation improve an LLM at solving mathematics?

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

A pre-registration-style design. It measures the **causal effect** of giving a solver access to the
idea-lineage GraphQL API ([`scripts/graphql_api.py`](../../scripts/graphql_api.py)) on its ability to
solve mathematics — and, critically, isolates whether any effect is due to the corpus's *structural
content* (operators, lineage, analogies) versus merely having a tool.

---

## 0 · DEFINE

**Objective.** Estimate the effect of corpus-navigation access on verified math-solving performance,
and the mechanism (which problems benefit, via which structural moves).

**Causal estimand.** Per problem *p* and arm *a*, the probability the solver produces a
**verified-correct** solution. The treatment effect is the contrast in that probability between arms.

**Unit of analysis.** A *trial* = (problem × arm × model × seed). Problems are the primary random
effect; we run multiple seeds because LLM output is stochastic.

**What "impact" means (scope / external validity).** Effects generalise to *problems whose solution
requires a structural move that the corpus represents* (operators SBO-1..7, GBO-1..2 over the sampled
domains/eras). We do **not** claim effects on arbitrary mathematics; the moderation analysis (H3) makes
the boundary explicit rather than assumed.

---

## 1 · HYPOTHESES (pre-registered)

| # | Hypothesis | Contrast | Direction |
|---|---|---|---|
| **H1** (primary) | Corpus access improves verified solve rate. | A1 − A0 | > 0 |
| **H2** (specificity / mechanism) | The gain is due to *structural* content, not scaffolding. | A1 − A2 | > 0 |
| **H3** (dose–response) | The A1−A0 gain is larger on problems whose technique is well-covered in the corpus. | interaction(arm × coverage) | > 0 |
| **H4** (process) | A1 raises the *operator-hit rate* (the move it tries matches the corpus-suggested move) and reduces dead-ends. | A1 vs A0 | hit ↑, dead-ends ↓ |
| **H5** (guardrail / no-harm) | On problems with **no** corpus-relevant technique, A1 ≈ A0, and A1 does **not** increase false "solved" claims. | A1 − A0 on off-corpus stratum | ≈ 0; overclaim not ↑ |

`A0` = primary endpoint baseline. **Primary endpoint:** verified solve rate, contrast A1 − A0, tested
with the H3 moderation as the confirmatory mechanism. H2 is the credibility-maker — without it a positive
H1 could just mean "tools help."

---

## 2 · CONDITIONS / ARMS

The naive A/B (solo vs +GraphQL) confounds *this corpus* with *having any tool, more context, more
steps*. Four arms decompose the effect:

| Arm | Solver gets | Isolates |
|---|---|---|
| **A0 — solo** | Problem only; no tools. | Baseline ability. |
| **A1 — idea-lineage** | Full GraphQL: `search`, `operators`, `breakthroughs(operator:)`, `mathematician.lineage`, `network`/`buildsOn`/`influences`. | The treatment. |
| **A2 — stripped/sham tool** | A tool with the *same shape and budget* as A1 but no structural signal: the corpus with operators/lineage/quality **removed** (names, dates, work titles only), or shuffled-irrelevant entries. | Scaffolding & extra tokens, **without** the structure. |
| **A3 — generic retrieval** (optional) | A general math-reference / web-search tool over comparable text. | Whether *generic* retrieval already captures the benefit. |

**Decomposition.** `A1−A0` = total tool effect · `A2−A0` = scaffolding effect · **`A1−A2` = structural-insight
effect (the thing only this corpus provides)** · `A1−A3` = structure vs generic retrieval.

**Budget parity (mandatory).** All arms share the *same caps*: max reasoning tokens, max tool calls,
wall-clock, and a single fixed solver prompt template. Otherwise A1 "wins" by spending more — record
tokens/calls/time as covariates regardless.

---

## 3 · THE INTERVENTION PROTOCOL (how the GraphQL is the treatment)

The A1 solver is an agent loop with one tool: a GraphQL call against the API. Reproducible recipe per
problem:

1. **Classify** the problem's likely technique/domain (free-text).
2. **Navigate** (≤ K queries): e.g.
   - `search(query: "<technique>")` → analogous mathematicians/breakthroughs;
   - `breakthroughs(operator: "SBO-4")` → exemplars of a cognitive move;
   - `mathematician(slug){ lineage { nodes edges } breakthroughs { primaryOperator{code label} } }`
     → the *structural template* (problem → representation shift → object) of an analogous case;
   - `mathematician.buildsOn / influences`, `network` → provenance of a technique.
3. **Extract insight** — the agent writes a short "structural prior": which operator(s) to attempt,
   what representation shift, what prior tool — **before** attempting the proof.
4. **Solve** under the shared budget.

The tool schema, K (e.g. 5), and the insight-extraction step are fixed and logged so the treatment is
exactly reproducible. The corpus is *strategic prior*, never the answer key (test problems are disjoint
from corpus breakthroughs — see §5).

---

## 4 · METRICS & RUBRICS

**Primary — verified correctness.** Graded by the [`math-solver`](../../.repo/skills/math-solver) protocol
(verification-first, CAS-gated) + an independent grader, **blind to arm**. Binary `solved`, plus a
partial-credit rubric (0–4): problem reformulated · key lemma/idea · derivation rigor · final answer correct.
*Never trust the solver's self-report* (PALS's Law).

**Mechanism / "insight" (the navigate-and-insight claim).**
- *operator-hit rate*: does the move the solver actually used match the corpus-suggested operator / the
  rubric's ground-truth move? (independently tagged)
- *analogy use*: did it cite/transfer an analogous breakthrough that genuinely applied?
- *dead-ends*: count of abandoned approaches before the productive one; *time-to-first-correct-idea*.

**Efficiency (normalisers).** reasoning tokens, tool calls, wall-clock, $ cost. Report accuracy *and*
accuracy-per-token so a win isn't just "did more."

**Calibration / honesty (guardrail).** false-solved rate (claimed solved but wrong) and abstention
quality — H5 requires the tool not inflate overclaiming.

Each metric carries a 0–N rubric in `experiment.json`; **no metric is a vibe — if it can't be measured,
it is recorded as "not measured."**

---

## 5 · PROBLEM SAMPLING & CONTAMINATION CONTROL

**Stratify by the corpus taxonomy** (so problems span the cognitive-move space):
strata = dominant operator × domain × era-cluster (e.g. *irrationality*, *modular forms*, *class field
theory*, *quadratic reciprocity* — clusters the API's `search` already surfaces). Add an **off-corpus
stratum** (techniques absent from the corpus) for the H5 guardrail.

**The test set must be disjoint from, and not memorisable as, the corpus** — five controls:
1. **Disjoint:** exclude the corpus's own breakthroughs from the test set (else circular + leaked).
2. **Post-cutoff:** prefer problems published *after* the model's training cutoff **and** after corpus
   authoring → defeats memorisation.
3. **Perturbation/canary set:** take known problems and alter constants/structure so a memorised answer
   fails but the *structural* approach still transfers — separates reasoning from recall.
4. **Memorisation probe:** in A0, check whether the model already "knows" answers it shouldn't; flag/stratify.
5. **Blind grading + arm-blind solver prompts** (the prompt never says which arm it is).

**Ground-truth tagging.** Each test problem gets an independent expert/rubric tag for its required
technique/operator and a *corpus-coverage* score (how represented that technique is, computed from the
API's `operatorUsage`/`search`) — this is the H3 moderator.

**Power / N.** Pilot first (≈20 problems) to fix difficulty (avoid floor/ceiling) and estimate variance;
then power the main run for the smallest effect worth detecting (e.g. ≥80% power to detect a +12–15pp
A1−A0 at α=0.05 → on the order of 80–150 problems × arms × ≥3 seeds; finalise from pilot variance).

---

## 6 · EXPERIMENTAL & STATISTICAL DESIGN

- **Within-problem, between-arm, repeated-seed.** Every problem is attempted under every arm → pairs out
  problem difficulty (high power). Each (problem × arm) run ≥3 seeds for LLM stochasticity.
- **No carryover:** each (problem, arm, seed) is an independent fresh model context (no shared memory);
  randomise arm order in logging only.
- **Model factor:** run ≥2 model tiers (e.g., a frontier and a smaller model) — corpus help often matters
  *more* for weaker models; report per-model and pooled.
- **Analysis:** mixed-effects logistic regression
  `solved ~ arm * coverage + tokens + (1 | problem) + (1 | model) + (1 | seed)`.
  Primary: arm contrast A1−A0 (and A1−A2 for H2); H3 = the `arm:coverage` interaction. Partial-credit:
  ordinal mixed model. Report effect sizes with 95% CIs, not just p-values; pre-register the primary
  endpoint and correct for the family of secondary contrasts (e.g. Holm).
- **Pre-register** §1–§6 (hash the doc) before collecting main-run data.

---

## 7 · THREATS TO VALIDITY (and mitigations)

| Threat | Mitigation |
|---|---|
| **Contamination** (answers memorised) | post-cutoff + perturbation set + memorisation probe (§5). |
| **Tool ≠ structure confound** | A2 sham/stripped arm; report A1−A2 as the headline mechanism. |
| **Budget confound** (more tokens win) | budget parity caps; tokens/calls as covariates; accuracy-per-token. |
| **Grader leakage / optimism** | CAS-verified + arm-blind independent grader; never trust self-report. |
| **Selection of easy/known problems** | stratified sampling incl. off-corpus + post-cutoff; pilot to avoid ceiling/floor. |
| **Stochasticity** | repeated seeds; random effects for seed; report variance. |
| **Researcher degrees of freedom** | pre-registered primary endpoint + analysis; multiplicity correction. |
| **Over-generalisation** | scope claims to covered techniques; H5 guardrail; report the moderation boundary. |

---

## 8 · PHASES (the experiment-lab loop, adapted)

- **Phase P (pilot, "Round 1").** ~20 problems, all arms, ≥3 seeds. Calibrate difficulty, validate the
  grader/CAS pipeline against hand-graded truth, estimate variance → finalise N and rubrics. Pre-register.
- **Phase M (main, "Round 2").** Full powered run; test H1, H2, H5. Honest report even if null.
- **Phase X (mechanism, "Round 3").** H3/H4: dose–response on coverage, operator-hit analysis, qualitative
  trace review of *why* corpus access helped (or didn't) — the "insight" story, evidence-cited.

**Decision criteria.** Ship the claim "corpus navigation helps" only if **A1>A0 and A1>A2** with CIs
excluding 0 on the primary endpoint; otherwise report the (still valuable) null/negative result.

---

## 9 · BUILD NOTES (runnable harness)

The repo already has the two halves: the **navigation substrate** (`scripts/graphql_api.py`, with
`search` now tokenised so multi-word technique queries work) and a **verification backbone**
(`math-solver`, CAS-gated). A harness would: load a problem bank (JSONL: id, statement, technique tag,
coverage, source, post-cutoff flag, gold answer/checker) → for each (problem, arm, seed) run the solver
with the arm's tool wiring → grade with the CAS/`math-solver` verifier (arm-blind) → write trials to
`trials.jsonl` → fit the mixed model. Per PALS's Law, the harness records every solver claim as unverified
until the verifier confirms it.

---

*Companion machine-readable definition: [`experiment.json`](./experiment.json).*
