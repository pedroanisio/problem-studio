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
PDF dossier over the entire idea-lineage corpus in [`static/refs/`](../static/refs) — scanned
**recursively**, so both the hand-authored instances in `static/refs/` and the tool-authored ones in
[`static/refs/generated/`](../static/refs/generated) are included. One section per mathematician, plus
corpus-wide analytics, the cross-instance import network, a glossary, and a data-provenance / verification
appendix.

## Quick start

```bash
python3 scripts/build_iande_fonts.py   # once: build the IBM Plex .ttf into scripts/fonts/
npm run gen:dossier                     # or: python3 scripts/generate_dossier.py
```

The first command converts the IBM Plex Sans/Mono weights (shipped system-wide as OpenType/CFF, which
reportlab cannot embed) to TrueType under `scripts/fonts/`. It is idempotent and only needs to run once;
if the fonts are missing the generator still runs but falls back to the PDF base-14 faces.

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
2. **Executive summary** — corpus KPIs (instances, breakthroughs, year span, nodes, edges, mean confidence),
   plus nationality spread and award coverage.
3. **Corpus-wide analytics** — breakthroughs over time; nationality distribution ("who is in the corpus");
   primary structural-operator (SBO) distribution; operator-by-role matrix; connection-type frequency;
   node-kind composition; edge quality and confidence; domains; largest maps.
4. **Cross-instance import network** — a circular chord diagram of the `owl:imports` "builds-on" edges
   between instances, coloured by author era and sized by in-degree (how often built upon).
5. **Mathematician profiles** (one per instance, ordered by author year) — a biographical vitae line
   (`schema:nationality` · `schema:affiliation` · `schema:award`, the award highlighted), the quoted
   biography and lineage-map summary, a table of classified breakthroughs (primary / secondary / generative
   operators), and the instance's internal idea-lineage graph (circular layout, nodes grouped into arcs by kind).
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

`rdflib`, `matplotlib`, `numpy`, `reportlab`, `fontTools` (already present in the project's Python
environment). The IBM Plex `.ttf` files are produced by [`build_iande_fonts.py`](../scripts/build_iande_fonts.py).

### IANDE design system

The dossier renders the **IANDE design system**, defined in two sibling modules:

- **Typography** — [`scripts/typography_iande.py`](../scripts/typography_iande.py). A closed Plex core:
  **IBM Plex Sans** for display + text (hierarchy by weight + size), **IBM Plex Mono** for every figure,
  code, identifier and the footer (tabular). Space Grotesk is the Lab-only expressive face and is *not*
  used here (this is not a Lab artifact). The type scale and roles follow the module's `SCALE`. Plex covers
  every corpus glyph (Latin Extended for names like *Erdős*, *Sierpiński*, *Fejér*, plus Greek π/ζ/Γ).
- **Colour** — [`scripts/palette_iande.py`](../scripts/palette_iande.py). The palette is **closed**:
  *"if it is not Graphite, White, or Teal, it does not exist."* There are no categorical hues — node-kinds
  and operators are separated by **label, position, and ordering**, never by arbitrary colour. **Teal is a
  semantic signal** reserved for the single most salient thing (the dominant operator, the highest-rank
  evidence, the primary role, active/central nodes). Ordered quantities (author era, counts, strength rank)
  use the one teal-anchored ramp (graphite → teal). Teal is never body text (WCAG AA); graphite-on-off-white
  carries all copy.

Because Plex is distributed as CFF/OpenType (which reportlab cannot embed), the required weights are
converted to TrueType once by `build_iande_fonts.py`; if absent, the generator falls back to the base-14 faces.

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
