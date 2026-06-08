#!/usr/bin/env python3
"""Research the SAMPLE-DATA space: derive the corpus taxonomy and per-technique
coverage from the idea-lineage corpus, so the problem bank can be stratified and
each problem given a `coverage` score (the H3 dose-response moderator).

Outputs work/coverage.json:
  - operators:   usage counts (primary/secondary/generative) per SBO/GBO operator
  - domains:     instances per domain
  - clusters:    auto-discovered technique clusters via the GraphQL-style `search`
                 over a seed of technique terms, with the matching mathematicians
  - strata:      a suggested stratification (operator x domain) with instance counts
  - coverage_fn: how to score a problem's corpus-coverage (documented)

Run:  python3 experiments/llm-math-corpus/coverage.py [--refs DIR]

This is descriptive analytics over the corpus — no LLM, fully deterministic.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter

import _bootstrap as B
from corpus import build_corpus

# A seed of technique terms spanning the corpus's cognitive-move space. Each is a
# free-text probe; the matching mathematicians define a candidate sampling cluster.
SEED_TECHNIQUES = [
    "irrationality measure", "modular forms", "class field theory",
    "quadratic reciprocity", "elliptic curves", "p-adic", "Galois theory",
    "probabilistic method", "transcendence", "representation theory",
    "topology invariants", "measure theory", "decidability", "category theory",
    "continued fractions", "L-functions", "cohomology", "quadratic forms",
]


def _search_score(m, q: str) -> int:
    """Same relevance scoring as the GraphQL API's search (kept in sync here so the
    coverage tool ranks identically). Tokenised OR with a phrase bonus."""
    import re
    ql = q.lower().strip()
    if not ql:
        return 0
    name = m.display_name.lower()
    bio = (m.bio or "").lower()
    mapd = (m.map_description or "").lower()
    bts = " || ".join(f"{b.name} {b.description or ''} {b.work_title or ''}"
                      for b in m.breakthroughs).lower()
    doms = " ".join(m.domains).lower()
    stop = {"the", "of", "and", "a", "an", "in", "on", "for", "to", "by", "with", "is", "as"}

    def fs(n):
        return ((10 if n in name else 0) + (2 if n in bio else 0) + (1 if n in mapd else 0)
                + (2 if n in bts else 0) + (1 if n in doms else 0))
    toks = [t for t in re.findall(r"[^\W_]+", ql) if len(t) >= 2 and t not in stop] or [ql]
    s = sum(fs(t) for t in toks)
    if len(toks) > 1 and any(ql in h for h in (name, bio, mapd, bts)):
        s += 5
    return s


def build_coverage(refs):
    corpus = build_corpus(refs, quiet=True)
    voc = corpus.vocab

    # operator usage (primary/secondary/generative/total)
    op = {k: Counter() for k in voc.operators}
    for m in corpus.people:
        for b in m.breakthroughs:
            for key, role in ((b.primary, "primary"), (b.secondary, "secondary"),
                              (b.generative, "generative")):
                if key:
                    op.setdefault(key, Counter())
                    op[key][role] += 1
                    op[key]["total"] += 1
    operators = {
        voc.operators.get(k, (k, k))[0]: {
            "label": voc.operators.get(k, (k, k))[1],
            "primary": op[k]["primary"], "secondary": op[k]["secondary"],
            "generative": op[k]["generative"], "total": op[k]["total"],
        }
        for k in sorted(op, key=lambda x: (not x.startswith("SBO"), x))
    }

    # domains
    dom = Counter()
    for m in corpus.people:
        for d in m.domains:
            dom[d] += 1
    domains = dict(dom.most_common())

    # technique clusters via search. A "strong" hit (score >= STRONG) means the term
    # matched the name or a breakthrough — not just one weak token like "theory"
    # brushing a domain string. Coverage is built from strong hits only, so the H3
    # moderator reflects genuine representation, not broad-token noise.
    STRONG = 6
    clusters = {}
    maxraw = 1
    for q in SEED_TECHNIQUES:
        scored = sorted(((_search_score(m, q), m) for m in corpus.people),
                        key=lambda t: -t[0])
        strong = [(m.slug, m.display_name, s) for s, m in scored if s >= STRONG]
        raw = sum(s for _, _, s in strong)
        maxraw = max(maxraw, raw)
        clusters[q] = {"raw": raw, "n_strong_members": len(strong),
                       "n_any_members": sum(1 for s, _ in scored if s > 0),
                       "members": strong[:8]}
    # normalise coverage to [0,1] across clusters (the H3 moderator scale)
    for q, c in clusters.items():
        c["coverage"] = round(c["raw"] / maxraw, 3)

    # suggested strata: operator x domain cells that actually occur, with counts
    strata = Counter()
    for m in corpus.people:
        prim = {b.primary for b in m.breakthroughs if b.primary}
        for d in m.domains:
            for p in prim:
                strata[f"{voc.operators.get(p, (p,))[0]} | {d}"] += 1
    strata_top = dict(sorted(strata.items(), key=lambda t: -t[1])[:40])

    return {
        "instances": len(corpus.people),
        "breakthroughs": sum(len(m.breakthroughs) for m in corpus.people),
        "operators": operators,
        "domains": domains,
        "technique_clusters": clusters,
        "strata_operator_x_domain": strata_top,
        "coverage_fn": ("To score a test problem: run its technique label through the "
                        "same `search` and read the cluster's `coverage` (0-1); or compute "
                        "the normalised summed relevance directly. Higher = better covered "
                        "= predicted larger A1-A0 gain (H3)."),
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Corpus coverage / sampling-strata research.")
    ap.add_argument("--refs", type=lambda s: __import__("pathlib").Path(s), default=B.REFS)
    ap.add_argument("--out", type=lambda s: __import__("pathlib").Path(s),
                    default=B.WORK / "coverage.json")
    args = ap.parse_args(argv)
    cov = build_coverage(args.refs)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(cov, indent=2, ensure_ascii=False), encoding="utf-8")
    # human summary
    print(f"[coverage] {cov['instances']} instances, {cov['breakthroughs']} breakthroughs")
    print("  operators (total uses):",
          ", ".join(f"{k}:{v['total']}" for k, v in cov["operators"].items()))
    print("  top technique clusters by coverage:")
    for q, c in sorted(cov["technique_clusters"].items(), key=lambda t: -t[1]["coverage"])[:10]:
        names = ", ".join(n for _, n, _ in c["members"][:3])
        print(f"    {c['coverage']:.2f}  {q:22} ({c['n_strong_members']} strong; {names} …)")
    print(f"[coverage] wrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
