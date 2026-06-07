---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-07"
---

# Idea-Lineage Dossier Generator

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

[`scripts/generate_dossier.py`](../scripts/generate_dossier.py) (re)generates a single, comprehensive
PDF dossier over the entire idea-lineage corpus in [`static/refs/`](../static/refs) — one section per
mathematician, plus corpus-wide analytics, the cross-instance import network, a glossary, and a
data-provenance / verification appendix.

## Quick start

```bash
npm run gen:dossier
# or, directly:
python3 scripts/generate_dossier.py
```

Output (the `dist/` tree is git-ignored — the PDF is a build artifact, not source):

```
dist/dossier/idea-lineage-dossier.pdf     # the dossier (~130 pages, 64 instances)
dist/dossier/assets/*.png                 # rendered charts & graphs (embedded in the PDF)
dist/dossier/corpus_summary.json          # written only with --stats-json
```

### Options

| Flag | Effect |
|---|---|
| `--refs DIR` | source directory of `*.ttl` instances (default `static/refs`) |
| `--out PATH` | output PDF path (default `dist/dossier/idea-lineage-dossier.pdf`) |
| `--assets DIR` | chart-image directory (default `<out-dir>/assets`) |
| `--limit N` | process only the first `N` instances (chronological) — for quick iteration |
| `--stats-json` | also write `corpus_summary.json` next to the PDF |

## What it contains

1. **Cover + methodology** — what is computed vs. quoted, and the PALS's-Law contract.
2. **Executive summary** — corpus KPIs (instances, breakthroughs, year span, nodes, edges, mean confidence).
3. **Corpus-wide analytics** — breakthroughs over time; primary structural-operator (SBO) distribution;
   operator-by-role matrix; connection-type frequency; node-kind composition; edge quality and confidence;
   domains; largest maps.
4. **Cross-instance import network** — a circular chord diagram of the `owl:imports` "builds-on" edges
   between instances, coloured by author era and sized by in-degree (how often built upon).
5. **Mathematician profiles** (one per instance, ordered by author year) — quoted biography and
   lineage-map summary, a table of classified breakthroughs (primary / secondary / generative operators),
   and the instance's internal idea-lineage graph (circular layout, nodes grouped into arcs by kind).
6. **Glossary** — every BCP operator (SBO/GBO), k-tree quality status, and evidence type, with corpus usage counts.
7. **Data Provenance & Verification** — the PALS's-Law appendix: every structural anomaly the parser
   detected (missing years/operators, edges without confidence, CL-6 operator-slotting violations, …),
   per-instance, never silently dropped.

## How it reads the data

The corpus is RDF/Turtle. The generator parses each instance with **rdflib** (a real RDF parser — malformed
Turtle is reported, never silently skipped), aggregates with **numpy/Counter**, renders charts and graphs with
**matplotlib**, and assembles the PDF (cover, bookmarked outline, resolved table of contents, footer) with
**reportlab**. Vocabulary labels (operator names, quality ranks, evidence types, connection-type labels) are
loaded *from the ontology files* (`idea-lineage-v2.ttl`, `breakthrough-cognition.ttl`, `ktree.ttl`) rather than
hardcoded, so the report stays in sync with the ontologies.

### Dependencies

`rdflib`, `matplotlib`, `numpy`, `reportlab` (already present in the project's Python environment).
Full-Unicode name rendering (e.g. *Erdős*, *Sierpiński*, *Fejér*) uses the DejaVu Sans font shipped with
matplotlib; if registration fails it falls back to Helvetica.

## Architectural contract (PALS's Law)

> ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of error.
> Absence of output verification is a design defect, not a runtime bug.
> All LLM output must be treated as untrusted and validated explicitly.

The `static/refs/*.ttl` corpus is LLM-authored symbolic data. This generator therefore treats it as untrusted
input: it parses defensively, collects structural anomalies, and surfaces every one of them in the report's
provenance appendix. Every prose figure in the report is either a value computed from the graph or a string
quoted verbatim from the source TTL — the script invents no biographical or mathematical facts. Operator
classifications and dates in the corpus are themselves an interpretive candidate model, not ground truth.

---

[↑ Back to the repository README](../README.md)
