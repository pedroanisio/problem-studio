"""Shared paths + sys.path bootstrap for the experiment toolkit.

Importing this module makes the repo's `scripts/` package (corpus.py, the GraphQL
data layer) importable, and exposes the canonical directories. Every tool in this
package starts with `import _bootstrap as B`.
"""
from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent                 # experiments/llm-math-corpus
REPO = HERE.parent.parent                               # repo root
SCRIPTS = REPO / "scripts"
REFS = REPO / "static" / "refs"                         # the live idea-lineage corpus
CONTROL_REFS = HERE / "control-corpus"                  # A2 structurally-blind corpus (generated)
WORK = HERE / "work"                                    # outputs: coverage.json, trials.jsonl, ...

for p in (str(SCRIPTS), str(HERE)):
    if p not in sys.path:
        sys.path.insert(0, p)

# The four experiment arms (see docs/experiments/llm-math-corpus-impact.md).
ARMS = ("A0_solo", "A1_idea_lineage", "A2_stripped", "A3_generic")
