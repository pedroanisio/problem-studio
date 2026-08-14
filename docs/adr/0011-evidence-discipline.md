---
title: "ADR-0011: Evidence Discipline (VISION v2 Parity, Batch 1)"
status: accepted
date: "2026-08-14"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-14"
---

# ADR-0011: Evidence Discipline (VISION v2 Parity, Batch 1)

| | |
|---|---|
| **Status** | Accepted (operator approved the four-batch parity plan; directive: implement Batch 1, strict TDD) |
| **Date** | 2026-08-14 |
| **Related** | [`FRAME-VISION.md`](../../FRAME-VISION.md) **v2** (requirements source — committed with this ADR), ADR-0004 (receipt discipline), ADR-0005 (resolution ≙ reading receipt), ADR-0009/0010 (the sweep this batch feeds) |
| **Scope** | Row-level evidence discipline: falsifiers, strength tiers, evidence lifecycle, negative-result certificates, reading receipts. No graph changes. |

## 1. What ships

1. **Falsifier + syntactic gate** — `Claim.falsifier` (optional until the
   Batch-4 flip). Admission refuses a falsifier that merely restates the claim
   (normalized equality/containment — the decidable half; vacuity in general
   is undecidable and stays a lint + standing contest target, exactly as the
   VISION prescribes). The sweep lints coverage: `falsifiers.missing` count +
   `falsifiers.vacuous` ids.
2. **Strength tiers** — `Evidence.strength ∈ witnessed|checked|measured|cited`,
   defaulted at write time from the evidence type:
   witnessed ← `E:PRF, E:DRV, E:WIT, E:CTR` · checked ← `E:CMP, E:ENM, E:AUT,
   E:COD` · cited ← `E:REF, E:RCL` · **no default** for `E:HEU, E:NIL`
   (heuristics prioritize investigation; they do not prove) · **nothing
   defaults to `measured`** — an environment binding must be authored.
   `measured` without `Evidence.environment` is a 422.
3. **Evidence lifecycle** — `valid → voided`, one-way. Voiding requires a
   `voidNote` (what failed, when, discovered how) and stamps `voidedAt`
   server-side; `voided → valid` is refused (a bad harness never quietly
   re-enters service — new evidence supersedes it). **The sweep demotes** a
   `VRF`/`DRV` claim whose every supporting evidence row is voided — to
   `OPN`, never `RFT` (the VISION's kept rule). Claims with *zero* evidence
   rows are untouched: absence of rows is not a voiding event.
4. **Negative-result certificates** — `certificateRef` +
   `certificateManifestRoot` (64-hex, 422 otherwise) on evidence; the sweep
   lists valid, uncertified negatives (`uncertifiedNegatives`) as backfill
   candidates. Rerunnability is asymmetric; certificates are what make sweeps
   affordable.
5. **Reading receipts** — `Citation.readAt` (the read event); the sweep counts
   `unreadCitations`. The content-hash + passage half of the receipt already
   exists as ADR-0005 quotation resolution; an unresolved, unread citation is
   now visibly a pointer, not evidence.

## 2. Decisions recorded

- **The strength mapping is authored data** (this ADR is its source), exposed
  through generated schemas; overriding at write is legal (an author may
  downgrade `E:CMP` to `witnessed` if the run was hand-checked line by line).
- **Scope-integrity for negatives** ships no mechanism in this batch: the
  mechanical form (statement immutability once settled) is an enforcement
  flip and rides Batch 4 with the falsifier requirement.
- **No-ungated-layers audit**: every read surface added since ADR-0007
  (slate, brief contestation, sweep reports, frontier) is a derived view over
  gated rows; none accepts writes. The CRUD manifest remains the only write
  surface, and every write passes the entity gates. Standing rule for future
  batches: convenience layers are views, never claims.

## 3. Consequences

- Additive minor (4.5.0); migration `0037` (one claim column, seven evidence
  columns, one citation column, two enums; no backfill — legacy evidence rows
  are `valid` with derived-on-write strength only for new rows).
- The sweep report grows three lint fields; consumers keying on
  `SweepResult` required fields must re-pin (SDK cycle in this release).
- Batch 2 (justification sets) builds directly on `strength`; Batch 4 flips
  falsifier requirement + min-strength enforcement as the planned major.
