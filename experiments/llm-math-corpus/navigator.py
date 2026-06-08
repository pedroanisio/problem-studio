#!/usr/bin/env python3
"""The arm tool surface: turn a free-text technique query into "navigation context"
the solver may read — in four modes, one per experiment arm.

  full      (A1) : the idea-lineage structure — operators (SBO/GBO), typed+qualified
                   lineage edges, analogous breakthroughs, build-on provenance.
  stripped  (A2) : the SAME entities/bibliography (names, years, works, domains,
                   related concepts) with the cognitive STRUCTURE removed — no
                   operators, no edge types/quality/confidence. Matched volume,
                   no structural signal. This is the control.
  generic   (A3) : generic Pólya-style heuristics, no corpus content (stand-in for
                   a generic-retrieval tool; wire real web search to harden).
  none      (A0) : no tool.

`card(m, mode)` is the single source of truth for what each arm may see, so the
control-data snapshot and the live A2 arm can never diverge.
"""
from __future__ import annotations

import re
from collections import Counter

# operator label lookup is filled lazily from the corpus vocab
_OPS: dict[str, tuple[str, str]] = {}


def set_vocab(vocab) -> None:
    global _OPS
    _OPS = dict(vocab.operators)


def _op(local: str | None):
    if not local:
        return None
    note, label = _OPS.get(local, (local, local))
    return f"{note} {label}"


def search_rank(people, q: str):
    """Relevance ranking identical to the GraphQL API's `search`."""
    ql = q.lower().strip()
    stop = {"the", "of", "and", "a", "an", "in", "on", "for", "to", "by", "with", "is", "as"}

    def score(m):
        name = m.display_name.lower()
        bio = (m.bio or "").lower()
        mapd = (m.map_description or "").lower()
        bts = " || ".join(f"{b.name} {b.description or ''} {b.work_title or ''}"
                          for b in m.breakthroughs).lower()
        doms = " ".join(m.domains).lower()

        def fs(n):
            return ((10 if n in name else 0) + (2 if n in bio else 0) + (1 if n in mapd else 0)
                    + (2 if n in bts else 0) + (1 if n in doms else 0))
        toks = [t for t in re.findall(r"[^\W_]+", ql) if len(t) >= 2 and t not in stop] or [ql]
        s = sum(fs(t) for t in toks)
        if len(toks) > 1 and any(ql in h for h in (name, bio, mapd, bts)):
            s += 5
        return s
    return sorted(((score(m), m) for m in people), key=lambda t: -t[0])


def _degree(m) -> Counter:
    deg: Counter = Counter()
    for a, b in m.graph_edges:
        deg[a] += 1
        deg[b] += 1
    return deg


def card(m, mode: str) -> dict:
    """The arm-visible record for one mathematician."""
    base = {
        "name": m.display_name,
        "year": m.birth_year,
        "nationality": m.nationality or None,
        "affiliation": m.affiliation or None,
        "domains": m.domains,
        "summary": m.map_description or m.bio or None,
    }
    if mode == "stripped":
        # entities + bibliography only — NO operators, NO typed/qualified lineage
        base["breakthroughs"] = [
            {"name": b.name, "year": b.year, "work": b.work_title or None,
             "author": b.author or None, "description": b.description or None}
            for b in m.breakthroughs
        ]
        # untyped related-concept names (volume parity), structure stripped
        names = {ln: info["name"] for ln, info in m.graph_nodes.items()}
        deg = _degree(m)
        base["related_concepts"] = [names[ln] for ln, _ in
                                    sorted(deg.items(), key=lambda t: -t[1])[:12] if ln in names]
        return base
    # full (A1): the structural signal
    base["breakthroughs"] = [
        {"name": b.name, "year": b.year, "work": b.work_title or None,
         "author": b.author or None, "description": b.description or None,
         "primary_operator": _op(b.primary), "secondary_operator": _op(b.secondary),
         "generative_source": _op(b.generative)}
        for b in m.breakthroughs
    ]
    deg = _degree(m)
    names = {ln: info["name"] for ln, info in m.graph_nodes.items()}
    kinds = {ln: info["kind"] for ln, info in m.graph_nodes.items()}
    top = [ln for ln, _ in sorted(deg.items(), key=lambda t: -t[1])[:12]]
    base["lineage_nodes"] = [{"name": names.get(ln, ln), "kind": kinds.get(ln, "?"),
                              "degree": deg[ln]} for ln in top]
    base["lineage_edges"] = [
        {"from": names.get(c.source, c.source), "type": c.ctype,
         "to": names.get(c.target, c.target), "quality": c.quality, "confidence": c.confidence}
        for c in m.connections if not c.cross_instance
    ][:14]
    return base


GENERIC_HEURISTICS = {
    "mode": "generic",
    "heuristics": [
        "Understand the problem: restate it; identify givens, unknowns, constraints.",
        "Try small cases / examples; look for a pattern or invariant.",
        "Consider a related/simpler problem you can solve; specialise or generalise.",
        "Change representation (algebraic ↔ geometric ↔ combinatorial); introduce notation.",
        "Work backwards from the goal; look for an equivalent reformulation.",
        "Check edge cases and verify the final answer independently.",
    ],
    "note": "Generic problem-solving scaffold (Pólya). No corpus content — A3 control.",
}


def navigate(corpus, query: str, mode: str, k: int = 5) -> dict:
    """Top-level navigation for an arm. Returns a structured context bundle."""
    if mode == "none":
        return {"mode": "none", "query": query, "cards": [], "note": "No navigation tool (A0)."}
    if mode == "generic":
        return {**GENERIC_HEURISTICS, "query": query}
    ranked = [m for s, m in search_rank(corpus.people, query) if s > 0][:k]
    return {
        "mode": mode, "query": query,
        "cards": [card(m, mode) for m in ranked],
        "note": ("Idea-lineage structural priors (operators + typed lineage of analogous cases)."
                 if mode == "full" else
                 "Bibliographic context for analogous cases — cognitive structure removed (A2 control)."),
    }


def render(bundle: dict) -> str:
    """Compact JSON rendering injected into the solver prompt."""
    import json
    return json.dumps(bundle, ensure_ascii=False, indent=2)
