#!/usr/bin/env python3
"""Runner: iterate (problem × arm × seed), solve, CAS-verify, append to trials.jsonl.

  # plumbing smoke test (no API key) — SYNTHETIC results, validates the pipeline:
  python3 experiments/llm-math-corpus/run_experiment.py \
      --problems experiments/llm-math-corpus/problems.sample.jsonl \
      --model mock:0.18 --arms A0_solo A1_idea_lineage A2_stripped --seeds 3

  # real pilot (needs `pip install anthropic` + ANTHROPIC_API_KEY):
  python3 experiments/llm-math-corpus/run_experiment.py \
      --problems <held-out-post-cutoff>.jsonl --model anthropic:claude-sonnet-4-6 \
      --arms A0_solo A1_idea_lineage A2_stripped A3_generic --seeds 5

Each (problem, arm, seed) is an independent call — no shared context, no carryover.
Resumable: existing (problem,arm,seed,model) rows in the output are skipped.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import _bootstrap as B
import navigator as nav
from corpus import build_corpus
from models import make_model
from solver import Budget, solve


def load_problems(path: Path) -> list[dict]:
    out = []
    for i, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        try:
            p = json.loads(line)
        except json.JSONDecodeError as exc:
            print(f"  ! bad JSON at {path.name}:{i}: {exc}", file=sys.stderr)
            continue
        if "id" in p and "statement" in p and "gold" in p:
            out.append(p)
        else:
            print(f"  ! skipping {path.name}:{i} (needs id, statement, gold)", file=sys.stderr)
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Run the LLM-math-corpus experiment.")
    ap.add_argument("--problems", type=Path, required=True)
    ap.add_argument("--refs", type=Path, default=B.REFS)
    ap.add_argument("--model", default="mock:0.0", help="mock | mock:<effect> | anthropic:<model>")
    ap.add_argument("--arms", nargs="+", default=list(B.ARMS))
    ap.add_argument("--seeds", type=int, default=3)
    ap.add_argument("--out", type=Path, default=B.WORK / "trials.jsonl")
    ap.add_argument("--max-tokens", type=int, default=4096)
    ap.add_argument("--max-context-chars", type=int, default=6000)
    ap.add_argument("--limit", type=int, default=None, help="cap number of problems (debug)")
    args = ap.parse_args(argv)

    problems = load_problems(args.problems)
    if args.limit:
        problems = problems[: args.limit]
    if not problems:
        print("error: no valid problems", file=sys.stderr)
        return 1

    corpus = build_corpus(args.refs, quiet=True)
    nav.set_vocab(corpus.vocab)
    model = make_model(args.model)
    budget = Budget(max_tokens=args.max_tokens, max_context_chars=args.max_context_chars)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    done = set()
    if args.out.exists():
        for ln in args.out.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(ln)
                done.add((r["problem_id"], r["arm"], r["seed"], r["model"]))
            except Exception:  # noqa: BLE001
                pass

    total = len(problems) * len(args.arms) * args.seeds
    n = skipped = solved = 0
    with args.out.open("a", encoding="utf-8") as fh:
        for p in problems:
            for arm in args.arms:
                for seed in range(args.seeds):
                    n += 1
                    if (p["id"], arm, seed, model.name if hasattr(model, "name") else
                            getattr(model, "model", "?")) in done:
                        skipped += 1
                        continue
                    trial = solve(corpus, p, arm, model, seed=seed, budget=budget)
                    solved += int(trial["verified"])
                    fh.write(json.dumps(trial, ensure_ascii=False) + "\n")
                    fh.flush()
                    if n % 20 == 0 or n == total:
                        print(f"  [{n}/{total}] {p['id'][:18]:18} {arm:16} "
                              f"seed{seed} → {'✓' if trial['verified'] else '·'}",
                              file=sys.stderr)
    print(f"[run] wrote {args.out} · {n - skipped} new trials ({skipped} skipped) · "
          f"{solved} verified-correct this run", file=sys.stderr)
    if args.model.startswith("mock"):
        print("[run] NOTE: --model mock → results are SYNTHETIC (pipeline validation only).",
              file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
