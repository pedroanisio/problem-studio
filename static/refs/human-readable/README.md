---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 (1M context) via Claude Code"
  date: "2026-07-23"
---

# Canonical Reference Documents — `static/refs/human-readable/`

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

---

↑ [Root README](../../../README.md) · [Docs index](../../../docs/README.md) · [PURPOSE.md](../../../PURPOSE.md)

## Read this before deleting anything here

**Six of the ten documents in this directory have zero inbound references
anywhere in the repository** (no source file, script, test, or doc mentions
them by filename). Roughly 146 KB of Markdown looks, to a filename-grep audit,
like dead weight.

**It is not dead weight.** These are the *canonical predecessor specifications*
that FRAME's controlled vocabulary is inherited from. `frame-vocabulary.md`
credits them by **name and version** — not by filename — which is precisely why
a filename grep finds nothing:

> `static/refs/human-readable/frame-vocabulary.md` §11 (inheritance table)
> attributes the quality axis, evidence, verdicts, clauses, and
> confidence-derivation to **EPCL**; the strategy/outcome/failure/frontier/
> insight/residue vocabulary to **TRAIL** ("adopted as-is"); the breakthrough
> operators `SBO`/`GBO` to **BCP** ("adopted as-is"); `BreakthroughClassification`
> and the `CL:*` / `MBC-*` / `NQ:*` codes to **BCP-VOCAB v1.0.0**; and
> `ProposedTrial`, `Clause`/`ClauseStatusUpdate`, `GateRecord`, `StructuralScan`,
> `Session`, and `ToolClass` to **SPARC v0.1.0**.

Deleting a file here does not break a build. It severs the provenance of terms
that are wire-enforced in `src/domain/frame-core.ts` and emitted into
`static/refs/schemas/frame.owl`.

---

## Inventory

| Document | Role | Inbound refs |
|---|---|---|
| [`frame-vocabulary.md`](./frame-vocabulary.md) | FRAME's ubiquitous language — the single source of truth for controlled-vocabulary terms. **Served at runtime.** | Many |
| [`frame-method.md`](./frame-method.md) | The FRAME method. **Served at runtime.** | Several |
| [`EPCL.md`](./EPCL.md) | EPCL v1.1.0 — Epistemic Problem Classification Language. Answers *"where are we?"* (epistemic state). Provenance for the EPCL alignment generator. | 2 |
| [`trail.md`](./trail.md) | TRAIL v0.1.0 — Trial Record & Insight Language. Answers *"how did we get here?"* (procedural history). Provenance for the TRAIL alignment generator. | 1 |
| [`breakthrough-cognition-spec-v1.2.md`](./breakthrough-cognition-spec-v1.2.md) | BCP v1.2 — Breakthrough Cognition Patterns Specification. Answers *"what structural move could change the problem?"*. Source spec behind `breakthrough-cognition.ttl`. | **0** |
| [`BCP-VOCAB-v1_0_0.md`](./BCP-VOCAB-v1_0_0.md) | BCP-VOCAB v1.0.0 — controlled phraseology companion to BCP v1.2. Origin of FRAME's `breakthroughClassification` (§6.3 of the vocabulary). | **0** |
| [`sparc.md`](./sparc.md) | SPARC — Structured Problem Attack with Recursive Cognition. The operating protocol that orchestrates EPCL + TRAIL + BCP into one execution loop with mandatory tool-call gates. Origin of FRAME's session/trial/gate entities. | **0** |
| [`epcl-owl-mapping.md`](./epcl-owl-mapping.md) | Design notes and expressivity analysis for `EPCL → OWL 2`. Declares its artifact as `epcl.ttl`. | **0** |
| [`trail-owl-mapping.md`](./trail-owl-mapping.md) | Design notes and expressivity analysis for `TRAIL → OWL 2`. Anchored to EPCL v1.1.0. | **0** |
| [`breakthrough-cognition-owl-mapping.md`](./breakthrough-cognition-owl-mapping.md) | Design notes for `BCP → OWL 2`. Declares its source spec as BCP v1.2 and its artifact as `breakthrough-cognition.ttl`. | **0** |

"Inbound refs" counts files elsewhere in the repository that mention the
document by filename, excluding the file itself.

---

## 1. Two documents are served at runtime

`GET /frame/vocabulary` reads these two files off disk and returns their
contents. The mapping is a hardcoded two-entry constant:

```ts
// src/application/frame/vocabulary.ts:72-75
const DOC_FILES = {
  vocabulary: "static/refs/human-readable/frame-vocabulary.md",
  method: "static/refs/human-readable/frame-method.md",
} as const;
```

Consequences:

- **`frame-vocabulary.md` and `frame-method.md` are shipped artifacts.** The
  `Dockerfile` copies `static/refs` into the image; `readDoc()` resolves the path
  against the app root (repo root in dev, `/app` in the image).
- Renaming or removing either file does not fail a build — the reader returns
  `null` on failure and the endpoint degrades silently. The regression surfaces
  only in `test/routes/frame-vocabulary.test.ts`.

## 2. Four documents are provenance for the OWL alignment generators

The `frame-*-align.ttl` bridges make FRAME's declared inheritance
machine-traceable. Each generator is **drift-proof on the FRAME side** (codes
read live from `src/domain/frame-core.ts`) and **pinned on the ancestor side**
(a frozen value set transcribed into the script). The transcription's authority
is the document in this directory.

| Generator | Ancestor side | Cited provenance | npm guard |
|---|---|---|---|
| [`scripts/generate-frame-epcl-align.ts`](../../../scripts/generate-frame-epcl-align.ts) | **EPCL v1.1.0 (FROZEN)** | Script comment: *"verbatim from `static/refs/schemas/epcl.ttl` / `static/refs/human-readable/EPCL.md`"* | `npm run check:frame-epcl-align` |
| [`scripts/generate-frame-trail-align.ts`](../../../scripts/generate-frame-trail-align.ts) | **TRAIL v0.1.0 (FROZEN)** | Script comment: *"verbatim from `static/refs/schemas/trail.ttl` / `static/refs/human-readable/trail.md`"* | `npm run check:frame-trail-align` |
| [`scripts/generate-frame-bcp-align.ts`](../../../scripts/generate-frame-bcp-align.ts) | **BCP v1.2 (FROZEN)** | Script comment cites `breakthrough-cognition.ttl` and `frame-vocabulary §6.1`. The `.ttl`'s own design notes ([`breakthrough-cognition-owl-mapping.md`](./breakthrough-cognition-owl-mapping.md)) name their source spec as [`breakthrough-cognition-spec-v1.2.md`](./breakthrough-cognition-spec-v1.2.md). | `npm run check:frame-bcp-align` |
| [`scripts/generate-frame-owl.ts`](../../../scripts/generate-frame-owl.ts) | — | **Consumes no document in this directory.** It emits `frame.owl` from operator-owned runtime sources only: `src/domain/frame-core.ts` constants and `src/application/crud/entities.ts` `ENTITIES` (per ADR-0002). | `npm run check:frame-owl` |

The BCP chain is one hop longer than the EPCL and TRAIL chains: the generator
cites the `.ttl`, and the `.ttl`'s design notes cite the spec. Stated here
explicitly so the link is not mistaken for absent.

`BCP-VOCAB-v1_0_0.md` and `sparc.md` back no generator. They are cited in
`frame-vocabulary.md` §11 as the origin of FRAME's `BreakthroughClassification`
(B6) and its session/trial/gate entities (B1–B5) respectively — vocabulary
provenance, not code provenance.

---

## 3. These are canonical EXTERNAL documents — exempt from Rule 5 frontmatter

**Do not add the standard agent disclaimer frontmatter to files in this
directory.** They are not agent-authored artifacts of this project; they are
predecessor specifications reproduced here so the alignment bridges have a
verifiable, verbatim source. Several already carry their own frontmatter, with
their own `version`, `date`, `source_spec`, and disclaimer wording. Two
(`sparc.md`, `trail.md`) carry no frontmatter at all and open directly with
their title.

Rewriting any of that would corrupt the verbatim reference the generators are
pinned against, and would make a "verbatim from …" comment a false claim.

[`CLAUDE.md`](../../../CLAUDE.md) Rule 5 mandates disclaimer frontmatter on
*"every Markdown document produced by an AI agent"*. These were not produced by
an agent operating on this repository — the exemption is a matter of authorship,
not of preference.

**This README is agent-authored and therefore does carry the frontmatter.**

### Narrow exception: correcting a claim about *this* repository

The one edit class that is legitimate here is fixing a statement the document
makes about **this repository's** layout, where that statement is false. An
observed example (uncommitted at the time of writing): the BCP v1.2 spec cited
its research report as `static/refs/BCP-Research Report.pdf`, a file that does
not exist — `static/refs/` contains only `human-readable/` and `schemas/`. The
correction reworded the citation to say the report is external and not vendored.

That edit is sound: it removes a false claim without touching an operator
definition or a value set, so the frozen `SBO`/`GBO` codes transcribed into
`generate-frame-bcp-align.ts` remain accurate. But note what it costs — the
document is now no longer byte-identical to the upstream spec. Record any such
edit in the document's own `changelog:` frontmatter, as that one did, because
nothing in the tooling will.

---

## 4. Known gap: the declared versions are pinned nowhere in `src/`

Every ancestor version this directory declares —

| Ancestor | Declared version | Declared in |
|---|---|---|
| EPCL | `1.1.0` | `EPCL.md` frontmatter; `generate-frame-epcl-align.ts` comment |
| BCP | `1.2` | `breakthrough-cognition-spec-v1.2.md` frontmatter; `generate-frame-bcp-align.ts` comment |
| BCP-VOCAB | `1.0.0` | `BCP-VOCAB-v1_0_0.md` frontmatter; `frame-vocabulary.md` §6.3, §11 |
| TRAIL | `0.1.0` | `trail.md` §; `generate-frame-trail-align.ts` comment |

— **corresponds to no constant in `src/`.** A repository-wide search for
`EPCL_VERSION`, `TRAIL_VERSION`, `BCP_VERSION`, or `VOCAB_VERSION` returns
nothing, and no version string for these ancestors appears in any runtime
source file.

The practical consequence, stated plainly because the alternative is a silent
failure mode:

- The `--check` guards verify that the **committed `.ttl` matches a fresh
  regeneration**. They do *not* verify that the frozen value set transcribed
  into a generator still matches the document it was transcribed from.
- If one of these documents were updated to a newer version, **nothing in the
  repository would detect it.** The generators would keep emitting the old
  frozen codes, the guards would keep passing, and the "verbatim from …"
  comments would quietly become false.

Version drift on the ancestor side is currently **undetectable by tooling**.
Treat any edit to a document in this directory as a change that requires
manually re-checking the corresponding generator's frozen value set.

---

↑ [Root README](../../../README.md)
