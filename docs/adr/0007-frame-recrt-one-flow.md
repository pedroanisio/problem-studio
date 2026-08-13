---
title: "ADR-0007: FRAME × RE-CRT — One Flow (the FRAME-VISION unification)"
status: accepted
date: "2026-08-13"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-13"
---

# ADR-0007: FRAME × RE-CRT — One Flow (the FRAME-VISION unification)

| | |
|---|---|
| **Status** | Accepted (operator directive 2026-08-13: "frame and re-crt must operate as ONE SINGLE flow/method — inspired on FRAME-VISION.md") |
| **Date** | 2026-08-13 |
| **Related** | [`FRAME-VISION.md`](../../FRAME-VISION.md) (requirements source), [`static/refs/schemas/re-crt.ttl`](../../static/refs/schemas/re-crt.ttl) (RE-CRT 6.2 OWL+SHACL), [`static/refs/schemas/frame-recrt-align.ttl`](../../static/refs/schemas/frame-recrt-align.ttl) (generated bridge, this ADR), ADR-0003 (claim transitions), ADR-0004 (trial-artifact receipts ≅ `recrt:EvidenceBundle`), ADR-0005 (resolvable evidence), `src/domain/frame-core.ts` |
| **Scope** | How FRAME (the operational ledger) and RE-CRT (the structural calculus) become one method, and in what order the remaining gaps close |

## 1. Context

Three artifacts describe overlapping ambitions:

- **FRAME** is the *operating system*: claims with a 2-D quality × lifecycle
  state, tool-gated evidence (GT-1..5 gate records), obstruction-driven
  frontier derivation, watch/observation/resumption loops — all live in this
  API.
- **RE-CRT 6.2** is the *calculus*: typed proof DAGs and obstruction DAGs,
  acyclicity as a structural law, a grounded three-way triage of open leaves
  (Dung 1995, [doi:10.1016/0004-3702(94)00041-X](https://doi.org/10.1016/0004-3702(94)00041-X);
  Caminada 2006, [doi:10.1007/11853886_11](https://doi.org/10.1007/11853886_11)),
  and content-addressed evidence receipts with a mandatory evidence gate.
- **FRAME-VISION.md** is the *requirements document*: the maze-map ("preserve
  the path, not just the conclusion"), Cartesian admission rules (Evidence /
  Division / Order / Enumeration), and the clean-slate session rule
  (`epistemic_status` ⊥ `session_disposition`).

They already interlock more than any document admitted: ADR-0004 copied
RE-CRT's `EvidenceBundle` fields verbatim into `TrialArtifact`; FRAME's
`depends_on` claim DAG with `assertClaimDagAcyclic` *is* RE-CRT's supports-DAG
acyclicity law; FRAME's Verification Law *is* RE-CRT's `EvidenceGateShape`
with an application-layer enforcer instead of SHACL. But the identification was
informal, and three VISION requirements had no mechanism at all.

## 2. Decision

**FRAME is the single flow. RE-CRT is its structural layer, not a second
method.** Concretely:

1. **One vocabulary, machine-traceable.** The generated
   `frame-recrt-align.ttl` (guarded by `check:frame-recrt-align` in
   `make check-frame` and CI, plus `test/unit/frame-recrt-align.test.ts`)
   records every identification with honest SKOS strength: one
   `owl:equivalentClass` (TrialArtifact ≅ EvidenceBundle — the verbatim
   borrow), `closeMatch` for shared laws carried differently (gate ≅
   EvidenceGateShape, `depends_on` ≅ `supports`), `broadMatch` where FRAME
   coarsens RE-CRT (frontier vs grounded triage). Both sides are drift-proof:
   FRAME codes come from `frame-core.ts`; every `recrt:` term is
   existence-checked against `re-crt.ttl`.

2. **The VISION requirement map** (each row names its enforcing mechanism —
   present tense = exists today):

   | FRAME-VISION requirement | Unified mechanism | Status |
   |---|---|---|
   | Evidence: "agent confidence is not evidence" | Verification Law: evidence tags require GateRecords (tool ⊥ gate axes); receipts are content-addressed (`TrialArtifact.manifestRoot` ≅ `recrt:manifestRoot`; quotation resolution stamps sha256 span digests, ADR-0005) | **Present** |
   | Division: atomic claims + `depends_on` | `claimRelationships.type = depends_on` (+ typed relatives) | **Present** |
   | Order: DAG, cycles structurally impossible | `assertClaimDagAcyclic` rejects cycle-creating edges at write time ≅ `recrt:AcyclicityShape` | **Present** |
   | Preserve the path (map/memory) | The ledger itself: works/quotations/evidence/gate-records/trials/artifacts + outbox events | **Present** |
   | Future intent attached to context | directions, attack-plans, proposed-trials, resumptions | **Present** |
   | Clean-slate sessions: `epistemic_status` ⊥ `session_disposition` | **`SessionAssessment`** — per (frameSession, claim): `unreviewed → accepted \| contested`, never mutating the claim's own state; slate read-model at session start | **Phase 1 (this release)** |
   | Obstruction triage with reinstatement (bypass defeats barrier) | Adopt RE-CRT's bypass/defeat structure on obstructions; upgrade `deriveFrontier` from severity-only to the grounded three-way labelling (`UnblockedOpen / BlockedButBypassed / BlockedNoBypass`) | **Phase 2** |
   | Enumeration: periodic full sweep, automatic demotion | A sweep operation: rerun verifiers (resolve quotations, verify artifact receipts, re-derive frontier/verdicts), demote claims whose support no longer holds (`proved_now` recomputation over the depends_on DAG) | **Phase 3** |

3. **Session dispositions never leak into epistemic state.** A `contested`
   disposition opens an investigation; only evidence (via the existing
   transition matrix, ADR-0003) moves `qualityStatus`/`lifecycleStatus`.
   This is the VISION's core inequality — `historical status != current-session
   acceptance` — implemented as two tables, not two fields of one row.

4. **Derived, never authored, everywhere.** RE-CRT's triage classes and
   FRAME's frontier remain reasoner/derivation outputs. Phase 2 must not add
   writable triage fields; it adds *structure* (bypass obstructions + defeat
   edges) from which triage derives.

## 3. Phase 1 (shipped with this ADR): SessionAssessment

- New CRUD resource `session-assessments`: `frameSessionId` (STRICT →
  frame-sessions), `claimId` (STRICT → claims), `disposition`
  (`unreviewed | accepted | contested`), `rationale?`. Unique per
  (session, claim); tenant-scoped like every ledger row.
- New read-model `GET /frame-sessions/{id}/slate`: every claim of the
  session's problem with its live epistemic state (`qualityStatus`,
  `lifecycleStatus`, `supersededBy`) joined with this session's disposition,
  defaulting `unreviewed` — the machine form of "the session inherits the
  record, not unquestioned truth".
- Contesting is cheap and reversible; nothing downstream reads dispositions
  as truth. (A later phase may surface contested-claim counts in the
  researcher brief.)

## 4. Alternatives considered

- **Import re-crt.ttl into frame.owl** (one ontology file): rejected — RE-CRT
  is standalone by declaration and versioned independently (6.1/6.2 pinned
  copies); a bridge preserves both provenances and lets RE-CRT evolve.
- **Adopt RE-CRT wholesale as the data model** (proof nodes replace claims):
  rejected — FRAME's ledger already carries tenancy, gates, events, SDK/MCP
  surfaces; RE-CRT's node calculus maps onto it rather than replacing it.
- **session_disposition as a column on claims**: rejected — it would make
  acceptance look like truth, the exact conflation the VISION forbids, and
  two sessions could not hold different dispositions simultaneously.

## 5. Consequences

- The bridge file becomes the fifth generated ontology artifact
  (`make gen-frame` / `make check-frame` grow one line each; CI enforces it).
- API grows one resource + one read-model (additive, 4.1.0); SDK/MCP follow
  through the standard pin → regen → release cycle.
- Phase 2 will need an obstruction-model extension (bypass kind + defeat
  edges) — schema-breaking risk is real and it rides its own ADR + major/minor
  decision when it lands.
- Phase 3's sweep builds on Phase 1: a sweep run is itself a frame session
  whose dispositions record what the sweep reopened.
