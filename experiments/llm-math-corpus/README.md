---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code (experiment-lab)"
  date: "2026-06-07"
---

# LLM × idea-lineage corpus — experiment toolkit

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

Tools to run the experiment designed in [`docs/experiments/llm-math-corpus-impact.md`](../../docs/experiments/llm-math-corpus-impact.md):
**does giving an LLM access to the idea-lineage corpus (via navigation) improve its math-solving, and is any gain due to the corpus's *structure* rather than just having a tool?**

All tools reuse the single parser [`scripts/corpus.py`](../../scripts/corpus.py); outputs land in `work/`.

## Pieces

| Tool | Role |
|---|---|
| `coverage.py` | **Research the sample data.** Corpus taxonomy: operator usage, domains, technique clusters with a 0–1 **coverage** score (the H3 moderator) and operator×domain strata → `work/coverage.json`. |
| `build_control_corpus.py` | **Research the control data.** Dumps the A1 (full) vs A2 (stripped) navigation views + an audit of exactly what structure the control withholds → `work/snapshot_full.json`, `work/snapshot_control.json`, `work/control_diff.md`. |
| `navigator.py` | The arm tool surface: `full` (A1 operators+typed lineage), `stripped` (A2 same entities, no structure), `generic` (A3 Pólya heuristics), `none` (A0). Single source of truth for what each arm sees. |
| `checker.py` | **CAS grading backbone** (sympy). A trial is *solved* only if this verifies the answer — never the model's self-report (PALS's Law). `--selftest`. |
| `models.py` | Pluggable backend: `mock` (synthetic, for plumbing) and `anthropic` (real; optional). |
| `solver.py` | One trial: navigate (per arm) → inject context (budget-capped, parity across arms) → generate → verify. |
| `run_experiment.py` | Iterate (problem × arm × seed) → `work/trials.jsonl`. Independent calls (no carryover); resumable. |
| `analyze.py` | Arm accuracies + the four contrasts with cluster-bootstrap 95% CIs + exact McNemar + H3 dose-response → `work/results.json`, `work/report.md`. |
| `problems.sample.jsonl` | 12 **CAS-verified fixtures** — pipeline validation only (in-corpus; **not** a valid test set). |

## Run it

```bash
# 1. research the sample space + the control data
python3 experiments/llm-math-corpus/coverage.py
python3 experiments/llm-math-corpus/build_control_corpus.py

# 2. validate the grader
python3 experiments/llm-math-corpus/checker.py --selftest

# 3. PLUMBING smoke test — no API key (results are SYNTHETIC):
python3 experiments/llm-math-corpus/run_experiment.py \
    --problems experiments/llm-math-corpus/problems.sample.jsonl \
    --model mock:0.18 --arms A0_solo A1_idea_lineage A2_stripped A3_generic --seeds 6
python3 experiments/llm-math-corpus/analyze.py

# 4. REAL pilot — needs `pip install anthropic` + ANTHROPIC_API_KEY, and a
#    HELD-OUT, POST-CUTOFF problem bank (see below):
python3 experiments/llm-math-corpus/run_experiment.py \
    --problems your_heldout.jsonl --model anthropic:claude-sonnet-4-6 \
    --arms A0_solo A1_idea_lineage A2_stripped A3_generic --seeds 5
python3 experiments/llm-math-corpus/analyze.py
```

## Authoring the real problem bank (the part only you can do)

The shipped fixtures are in-corpus classics — they validate the harness but are
**contaminated** for inference. For a valid run, build a JSONL where each problem is:

- **held-out** (its result is not one of the corpus's own breakthroughs),
- **post-cutoff** when possible (`"post_cutoff": true`) to defeat memorisation,
- optionally **perturbed** (altered constants so a memorised answer fails but the
  structural approach still transfers),
- tagged with `technique` + `coverage` (read from `coverage.py`) for the H3 test,
- given a **CAS-checkable** `gold` (`sympy_eq` / `numeric` / `boolean` / `set` /
  `minpoly` / `exact_str`) — verify it with `checker.py` before trusting it.

Include an **off-corpus stratum** (`coverage: 0.0`) for the H5 guardrail.

## Honesty rails (built in)

- Grading is CAS-verified and arm-blind; a model claiming "solved" proves nothing.
- `mock` results are labelled **SYNTHETIC** everywhere; never read them as findings.
- Every contrast reports a 95% CI; if it includes 0, `analyze.py` says
  "not distinguishable from 0". The decision rule requires **A1>A0 *and* A1>A2**.
- Arms share an identical context budget; injected size + tokens are logged so a
  win can't be just "spent more".

---

[↑ Experiment design](../../docs/experiments/llm-math-corpus-impact.md) · [GraphQL API](../../docs/graphql-api.md)
