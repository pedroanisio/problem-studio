---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-07"
---

# Generated idea-lineage instances

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

This bucket holds idea-lineage instances authored by the **Problem Studio** tool
([`scripts/problem_studio.py`](../../../scripts/problem_studio.py)) — Claude (Anthropic SDK)
driven through MCP tools + web search, then forced through the corpus guard and the
schema-grounded RDF audit (`verify -> fix` loop) before landing here.

They are separated from the hand-authored instances in [`../`](../) so the provenance
is explicit, but they are **not** quarantined: the guard
([`scripts/check-idea-lineage.mjs`](../../../scripts/check-idea-lineage.mjs)) and the
studio's verifier both scan this bucket, so every file here is held to the same
invariants as the rest of the corpus (CL-6, §17 cardinality, root disjointness,
cross-reference resolution, `owl:imports` completeness, no dangling terms).

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of error.
Absence of output verification is a design defect, not a runtime bug. Every file in
this directory passed `npm run check:idea-lineage` and the studio audit at authoring
time — re-run them after any edit.

## Provenance

Each instance is generated, but factual claims (dates, theorems, attributions,
nationality, birthplace, prizes) are web-verified during authoring and omitted when
unverifiable. Treat them as an interpretive candidate model, per the project
`DISCLAIMER.md`, and verify against primary sources before relying on any claim.

## Regenerate / extend

```bash
. .venv-studio/bin/activate
python scripts/problem_studio.py generate "Bernhard Riemann"   # -> generated/riemann.ttl
```

Back to the corpus root: [`../`](../) · project root: [`../../../README.md`](../../../README.md)
