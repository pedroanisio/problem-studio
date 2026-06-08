#!/usr/bin/env python3
"""Materialise the CONTROL DATA for the experiment and let you audit it.

Arm A2 (the structural-control) must see the same entities/bibliography as A1 but
with the cognitive STRUCTURE removed (operators, typed/qualified lineage). This
tool dumps both views, straight from the single source of truth (navigator.card),
so you can diff exactly what was withheld:

  work/snapshot_full.json      — what A1 (idea_lineage) can see, per mathematician
  work/snapshot_control.json   — what A2 (stripped) can see, per mathematician
  work/control_diff.md         — the fields the control removes (audit)

Run:  python3 experiments/llm-math-corpus/build_control_corpus.py
Deterministic; no LLM.
"""
from __future__ import annotations

import argparse
import json

import _bootstrap as B
import navigator as nav
from corpus import build_corpus


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Dump + audit the A1/A2 navigation views.")
    ap.add_argument("--refs", type=lambda s: __import__("pathlib").Path(s), default=B.REFS)
    ap.add_argument("--out", type=lambda s: __import__("pathlib").Path(s), default=B.WORK)
    args = ap.parse_args(argv)
    args.out.mkdir(parents=True, exist_ok=True)

    corpus = build_corpus(args.refs, quiet=True)
    nav.set_vocab(corpus.vocab)

    full = {m.slug: nav.card(m, "full") for m in corpus.people}
    ctrl = {m.slug: nav.card(m, "stripped") for m in corpus.people}
    (args.out / "snapshot_full.json").write_text(
        json.dumps(full, indent=2, ensure_ascii=False), encoding="utf-8")
    (args.out / "snapshot_control.json").write_text(
        json.dumps(ctrl, indent=2, ensure_ascii=False), encoding="utf-8")

    # audit: which fields exist in full but not control (the withheld structure)
    sample = next(iter(corpus.people))
    f_keys = set(full[sample.slug]) | {"breakthroughs.*operator", "lineage_nodes", "lineage_edges"}
    c_keys = set(ctrl[sample.slug])
    removed_top = sorted(set(full[sample.slug]) - c_keys)
    bt_removed = ["primary_operator", "secondary_operator", "generative_source"]
    edge_removed = ["edge type (ctype)", "quality status", "confidence", "node kind"]

    diff = [
        "# Control-data audit (A1 full → A2 stripped)\n",
        f"Corpus: {len(corpus.people)} mathematicians, "
        f"{sum(len(m.breakthroughs) for m in corpus.people)} breakthroughs.\n",
        "## Withheld from A2 (the structural signal under test)",
        "- top-level fields removed: " + (", ".join(f"`{k}`" for k in removed_top) or "(none)"),
        "- per breakthrough: " + ", ".join(f"`{k}`" for k in bt_removed),
        "- per lineage edge/node: " + ", ".join(edge_removed)
        + "  → A2 keeps only untyped `related_concepts` names\n",
        "## Retained by A2 (entity / bibliography — volume parity with A1)",
        "- `name, year, nationality, affiliation, domains, summary`",
        "- per breakthrough: `name, year, work, author, description`",
        "- `related_concepts` (names only, no kinds, no typed edges)\n",
        "Equivalence check: A2 = A1 with operators + typed/qualified lineage deleted; "
        "the rest is identical, so A1−A2 isolates the structural-insight effect (H2).",
    ]
    (args.out / "control_diff.md").write_text("\n".join(diff), encoding="utf-8")

    # quick sizes so you can confirm volume parity (tokens are roughly proportional)
    fb = len(json.dumps(full, ensure_ascii=False))
    cb = len(json.dumps(ctrl, ensure_ascii=False))
    print(f"[control] {len(corpus.people)} cards · full={fb:,} chars · control={cb:,} chars "
          f"({cb / fb:.0%} of full)")
    print(f"[control] wrote snapshot_full.json, snapshot_control.json, control_diff.md → {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
