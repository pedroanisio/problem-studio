#!/usr/bin/env python3
"""Analyse trials.jsonl → arm accuracies, the pre-registered contrasts, and the
H3 dose-response. Dependency-light (numpy + stdlib): cluster-bootstrap CIs and an
exact McNemar test, so no statsmodels/scipy required.

  python3 experiments/llm-math-corpus/analyze.py [--trials work/trials.jsonl]

Writes work/results.json and work/report.md. Honest by construction: if a contrast's
95% CI includes 0, it is reported as "not distinguishable from 0".
"""
from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict

import numpy as np

import _bootstrap as B

PRIMARY_CONTRASTS = [
    ("A1_idea_lineage", "A0_solo", "H1 total tool effect (primary)"),
    ("A1_idea_lineage", "A2_stripped", "H2 structural-insight effect (mechanism)"),
    ("A2_stripped", "A0_solo", "scaffolding effect"),
    ("A1_idea_lineage", "A3_generic", "structure vs generic retrieval"),
]


def load(path):
    rows = []
    for ln in path.read_text(encoding="utf-8").splitlines():
        ln = ln.strip()
        if ln:
            rows.append(json.loads(ln))
    return rows


def _per_problem_arm_rate(rows):
    """{(problem, arm): mean(verified) over seeds}, plus per-(problem,seed) booleans."""
    agg = defaultdict(list)
    paired = defaultdict(dict)  # (problem, seed) -> {arm: verified}
    for r in rows:
        agg[(r["problem_id"], r["arm"])].append(int(r["verified"]))
        paired[(r["problem_id"], r["seed"])][r["arm"]] = int(r["verified"])
    rate = {k: float(np.mean(v)) for k, v in agg.items()}
    return rate, paired


def _cluster_bootstrap(problems, stat_fn, n=2000, rng=None):
    rng = rng or np.random.default_rng(12345)
    problems = list(problems)
    if not problems:
        return (float("nan"), float("nan"))
    draws = []
    for _ in range(n):
        sample = [problems[i] for i in rng.integers(0, len(problems), len(problems))]
        val = stat_fn(sample)
        if val is not None and not math.isnan(val):
            draws.append(val)
    if not draws:
        return (float("nan"), float("nan"))
    return (float(np.percentile(draws, 2.5)), float(np.percentile(draws, 97.5)))


def _mcnemar_exact(paired, a, b):
    """Exact two-sided McNemar on (problem,seed)-paired binaries for arms a vs b."""
    disc_b = disc_c = 0  # b: a=1,b=0 ; c: a=0,b=1
    for d in paired.values():
        if a in d and b in d:
            if d[a] == 1 and d[b] == 0:
                disc_b += 1
            elif d[a] == 0 and d[b] == 1:
                disc_c += 1
    n = disc_b + disc_c
    if n == 0:
        return {"discordant_ab": disc_b, "discordant_ba": disc_c, "p_value": 1.0}
    k = min(disc_b, disc_c)
    tail = sum(math.comb(n, i) for i in range(k + 1)) * (0.5 ** n)
    return {"discordant_ab": disc_b, "discordant_ba": disc_c,
            "p_value": min(1.0, 2.0 * tail)}


def analyze(rows):
    arms = sorted({r["arm"] for r in rows})
    problems = sorted({r["problem_id"] for r in rows})
    rate, paired = _per_problem_arm_rate(rows)
    models = sorted({r.get("model") for r in rows})

    # per-arm accuracy + cluster-bootstrap CI
    per_arm = {}
    for arm in arms:
        vals = [int(r["verified"]) for r in rows if r["arm"] == arm]
        acc = float(np.mean(vals)) if vals else float("nan")

        def stat(sample, arm=arm):
            xs = [rate[(p, arm)] for p in sample if (p, arm) in rate]
            return float(np.mean(xs)) if xs else float("nan")
        lo, hi = _cluster_bootstrap(problems, stat)
        per_arm[arm] = {"accuracy": round(acc, 4), "ci95": [round(lo, 4), round(hi, 4)],
                        "n_trials": len(vals)}

    # contrasts: paired per-problem difference + cluster bootstrap + McNemar
    contrasts = []
    for a, b, label in PRIMARY_CONTRASTS:
        if a not in arms or b not in arms:
            continue
        common = [p for p in problems if (p, a) in rate and (p, b) in rate]
        diffs = [rate[(p, a)] - rate[(p, b)] for p in common]
        if not diffs:
            continue
        eff = float(np.mean(diffs))

        def stat(sample, a=a, b=b):
            ds = [rate[(p, a)] - rate[(p, b)] for p in sample
                  if (p, a) in rate and (p, b) in rate]
            return float(np.mean(ds)) if ds else float("nan")
        lo, hi = _cluster_bootstrap(common, stat)
        mc = _mcnemar_exact(paired, a, b)
        contrasts.append({
            "contrast": f"{a} − {b}", "label": label,
            "effect_pp": round(100 * eff, 2),
            "ci95_pp": [round(100 * lo, 2), round(100 * hi, 2)],
            "distinguishable_from_0": not (lo <= 0 <= hi),
            "mcnemar": mc, "n_problems": len(common),
        })

    # H3 dose-response: per-problem (A1 − A0) vs coverage
    dose = None
    if "A1_idea_lineage" in arms and "A0_solo" in arms:
        cov = {}
        for r in rows:
            if r.get("coverage") is not None:
                cov[r["problem_id"]] = float(r["coverage"])
        pts = [(cov[p], rate[(p, "A1_idea_lineage")] - rate[(p, "A0_solo")])
               for p in problems
               if p in cov and (p, "A1_idea_lineage") in rate and (p, "A0_solo") in rate]
        if len(pts) >= 3:
            xs = np.array([x for x, _ in pts])
            ys = np.array([y for _, y in pts])
            r = float(np.corrcoef(xs, ys)[0, 1]) if xs.std() > 0 and ys.std() > 0 else float("nan")
            dose = {"n": len(pts), "pearson_r_effect_vs_coverage": round(r, 3),
                    "interpretation": "H3 predicts r > 0 (effect grows with corpus coverage)"}

    return {"models": models, "arms": arms, "n_problems": len(problems),
            "per_arm": per_arm, "contrasts": contrasts, "dose_response": dose}


def to_report(res, synthetic):
    L = ["# Experiment results — LLM × idea-lineage corpus\n"]
    if synthetic:
        L.append("> ⚠ **SYNTHETIC (mock) data — pipeline validation only, not a finding.**\n")
    L.append(f"Models: {', '.join(map(str, res['models']))} · problems: {res['n_problems']}\n")
    L.append("## Accuracy by arm (verified-correct, cluster-bootstrap 95% CI)\n")
    L.append("| arm | accuracy | 95% CI | trials |")
    L.append("|---|---|---|---|")
    for arm, d in res["per_arm"].items():
        L.append(f"| {arm} | {d['accuracy']:.3f} | "
                 f"[{d['ci95'][0]:.3f}, {d['ci95'][1]:.3f}] | {d['n_trials']} |")
    L.append("\n## Contrasts (percentage points; paired by problem)\n")
    L.append("| contrast | effect (pp) | 95% CI | ≠0? | McNemar p | meaning |")
    L.append("|---|---|---|---|---|---|")
    for c in res["contrasts"]:
        L.append(f"| {c['contrast']} | {c['effect_pp']:+.1f} | "
                 f"[{c['ci95_pp'][0]:+.1f}, {c['ci95_pp'][1]:+.1f}] | "
                 f"{'yes' if c['distinguishable_from_0'] else 'no'} | "
                 f"{c['mcnemar']['p_value']:.3g} | {c['label']} |")
    if res["dose_response"]:
        d = res["dose_response"]
        L.append(f"\n## H3 dose-response\n\nPearson r(effect, coverage) = "
                 f"**{d['pearson_r_effect_vs_coverage']}** over {d['n']} problems. "
                 f"{d['interpretation']}.")
    L.append("\n## Decision rule\n\nShip the claim only if **A1−A0 > 0 and A1−A2 > 0** with "
             "95% CIs excluding 0; otherwise report the null/negative result.")
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Analyse experiment trials.")
    ap.add_argument("--trials", type=lambda s: __import__("pathlib").Path(s),
                    default=B.WORK / "trials.jsonl")
    ap.add_argument("--out", type=lambda s: __import__("pathlib").Path(s), default=B.WORK)
    args = ap.parse_args(argv)
    rows = load(args.trials)
    if not rows:
        print("error: no trials", __import__("sys").stderr)
        return 1
    res = analyze(rows)
    synthetic = any(str(m).startswith("mock") for m in res["models"])
    (args.out / "results.json").write_text(json.dumps(res, indent=2), encoding="utf-8")
    report = to_report(res, synthetic)
    (args.out / "report.md").write_text(report, encoding="utf-8")
    print(report)
    print(f"\n[analyze] wrote {args.out/'results.json'} and {args.out/'report.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
