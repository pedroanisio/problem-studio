---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# Reconciliation: running the detector, and reading the result

This work is subject to the methodological caveats and commitments described in
[@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable
> reference should be taken for granted.

Back to [docs/README.md](./README.md) · [root README](../README.md) ·
ADR: [0027](./adr/0027-reconciliation-and-system-state.md) ·
See also: [ledger-provenance.md](./ledger-provenance.md)

---

## What this is for

The FRAME laws are enforced **on the way in**, at a gate in the HTTP write path.
Reconciliation asks the opposite question: *given what is stored right now, does
the record still support what the rows claim?*

Four things produce a ledger that no gate would admit today:

- a gate added after a row was written (ADR-0021's mandatory session was
  deliberately not backfilled);
- a bug since fixed, whose rows survived the fix;
- a sweep that demoted a premise while a dependent claim was never re-derived;
- **a writer with a direct database connection**, against which the HTTP gates
  are not a control at all (see `writePath` in
  [ledger-provenance.md](./ledger-provenance.md)).

---

## 1. Running it

```bash
curl -sX POST "$API/problems/$PROBLEM_ID/reconcile" \
  -H "authorization: Bearer $JWT" -H 'content-type: application/json' -d '{}'
```

```jsonc
{
  "problemId": "…",
  "posture": "report",
  "ranAt": "2026-08-15T…",
  "checked": 15,          // laws in the registry
  "divergent": 1,
  "acted": 0,             // always 0 under "report"
  "resolved": 0,          // open findings this run no longer derives
  "findings": [{
    "law": "ADR-0011:evidence-lifecycle",
    "rule": "evidence-void-terminal",
    "subjectType": "claim",
    "subjectId": "…",
    "affectedClaimId": "…",
    "detail": "stored VRF, but every supporting evidence row is voided …",
    "observed": "VRF",
    "action": "reported"
  }]
}
```

`checked: 15` counts the laws in the **registry**, not the laws this run could
decide. Six have detectors; the other nine are reported as unchecked by
[`GET /system/state`](#3-the-system-state-view). Never read a small `divergent`
as a clean ledger without looking at `uncheckedLaws`.

### Report-only is the default, and enforcement is not yours to enable

```bash
# Refused (422) unless the OPERATOR set RECONCILE_ENFORCE_ENABLED:
curl -sX POST "$API/problems/$PROBLEM_ID/reconcile" \
  -H "authorization: Bearer $JWT" -H 'content-type: application/json' \
  -d '{"posture":"enforce"}'
```

Two gates, deliberately: the request parameter **and** the server-side flag.

The refusal matters as much as the feature. A helpful implementation would
downgrade to report-only and return `200 { "acted": 0 }` — which a caller would
reasonably read as *the ledger was clean*. It is refused instead, and the
refusal names the environment variable.

---

## 2. What enforcement actually does

| Divergence | Action | Why |
|---|---|---|
| The claim's own record does not support its status (`C2`, `ADR-0011:*`) | **demote to `OPN`** | Unsupported is not false |
| The claim's *support* is inadmissible (`VISION:methodic-doubt`, `VISION:contradiction`) | **quarantine** | The claim may be true; its justification is not usable |
| A cycle (`C5`) | **report only** | Every member is equally implicated |
| A law with no declared policy | **report only** | A detector can arrive before a decision does |

Three rules worth stating plainly, because each is a way this could damage a
ledger:

1. **`OPN`, never `RFT`.** A claim whose evidence was voided has lost its
   standing, not acquired a refutation. Writing `RFT` would assert something the
   record does not support — the same defect this machinery exists to remove,
   pointing the other way.
2. **Quarantine says only what is true.** ADR-0014's quarantine means *unusable
   as a premise until resolved*. Demoting instead would make a claim about the
   claim that its record does not make.
3. **No action without a target.** Picking one claim out of a cycle is
   arbitrary; demoting all of them could empty a problem over a single bad edge.

A claim is acted on **once**, however many findings name it. Demotion wins over
quarantine, because it subsumes it.

Every action writes an audit row with `systemActor: "reconcile"` and the causing
law (see [ledger-provenance.md](./ledger-provenance.md)), and increments
`frame_conformance_findings_total{law, rule, action}`.

---

## 3. Reading what it found

```bash
curl -s "$API/problems/$PROBLEM_ID/conformance-findings?state=open" \
  -H "authorization: Bearer $JWT"
```

`state` is `open`, `resolved`, or `all` (default). The query schema is strict —
a parameter the handler cannot honour is refused, not ignored.

Two fields carry the weight:

- **`observedAt` — first seen, and never bumped on re-observation.** "How long
  has this been wrong" is the question that separates a fresh bug from rot, and
  the only reason findings are persisted rather than returned and forgotten.
- **`resolvedAt` — set when a later run no longer derives the divergence.**
  Findings are **closed, never deleted**: the record that it happened is the
  point. Without closing, the open count only grows and stops meaning anything.

Re-running does not duplicate an open finding. The same divergence recurring
*after* it was resolved is a **new** finding with its own age, not a resurrection
of the old one.

> There is **no route that creates or deletes a finding.** The reconciliation run
> is the only writer, and `conformance_findings` is deliberately not a CRUD
> entity — a client able to delete a finding could erase the evidence of its own
> divergence.

---

## 4. The system-state view

```bash
curl -s "$API/system/state" -H "authorization: Bearer $JWT"
```

Four sections in one authenticated, tenant-scoped call:

```jsonc
{
  "rules": [{ "id": "C2", "enforcedBy": "…", "detector": "…", "backstop": null,
              "refusals": 12, "openFindings": 1 }],
  "coverage": { "total": 15, "withDetector": 6, "withBackstop": 3,
                "fullBackstops": 0, "undetected": [...], "unbacked": [...] },
  "ledger": { "claims": { "ASR": 40, "VRF": 3 }, "quarantined": 0, "dirty": 2,
              "openSessions": [{ "frameSessionId": "…", "unreviewed": 5 }] },
  "divergence": { "openFindings": 1, "resolvedFindings": 4,
                  "byLaw": { "ADR-0011:evidence-lifecycle": 1 },
                  "oldestObservedAt": "…", "oldestAgeSeconds": 91240,
                  "uncheckedLaws": [...] }
}
```

### Read zero findings correctly

**A clean ledger and an unchecked law both produce zero findings.** That is why
`coverage.undetected` and `divergence.uncheckedLaws` are published beside the
counts. A view that could not tell them apart would report a system as healthy
when most of its rules are unenforced outside the write path — "no divergence
found" over a law nothing checks is the same lie as a green test that asserts
nothing.

So: **absence from `byLaw` means _unchecked_ for any law in `uncheckedLaws`, and
_clean_ only for the rest.**

Likewise `fullBackstops: 0` is the honest headline for backstops: three laws have
a database constraint and **not one is held completely**, so `withBackstop: 3`
alone would read as more coverage than exists.

### Other things it tells you

- **`rules[].refusals`** — how often each law has refused a write **in this
  process** (a restart resets it; that is what a counter means). A law whose
  refusals sit at flat zero over a long window is either genuinely unreachable or
  has rotted into a no-op, and until detectors cover everything this is the only
  signal that separates the two.
- **`ledger.openSessions[].unreviewed`** — counted **per session against that
  session's own watermark** (ADR-0022). Aggregating problem-wide is exactly the
  bug ADR-0022 fixed: one agent's sweep silently emptying another's queue. A
  session is *open* when it has neither a verdict nor a termination reason — the
  same test the session-boundary law uses.

---

## 5. Running it on a schedule (ADR-0029)

Until v9.6.0 reconciliation only ran when a caller asked, so the window between a
bypass being written and anyone noticing was unbounded. The worker closes that:

```bash
RECONCILE_WORKER_ENABLED=1          # off by default
RECONCILE_WORKER_INTERVAL_MS=900000 # every 15 minutes
RECONCILE_WORKER_BUDGET=10          # problems per tick
```

Four things it will not do:

- **It will not enforce because it is a scheduler.** It reads
  `RECONCILE_ENFORCE_ENABLED` exactly as the route does. With that unset, an
  enabled worker reports and mutates nothing.
- **It will not run unbounded.** Each tick takes at most `BUDGET` problems and
  reports `skipped` — a silent cap would read as full coverage.
- **It will not starve a problem.** A round-robin cursor rotates over problems
  and wraps, so a budget smaller than the problem count still reaches everything
  over successive ticks. *The cursor is in memory: a restart resumes from the
  beginning of the cycle rather than mid-cycle.*
- **It will not die quietly.** A failing tick increments
  `frame_reconcile_worker_runs_total{outcome="error"}` and is logged; one failing
  problem does not abort the pass.

A tick is also callable directly, for a one-off pass without enabling the loop:

```ts
import { reconcileTick } from "./src/application/frame/reconcile-worker.js";
const summary = await reconcileTick({ budget: 50 });
```

---

## 6. What the sweep reports about provenance (ADR-0033)

Reconciliation asks whether stored state matches the record. Two sweep lints ask
a question one step earlier: **is there a record of the work at all?**

```jsonc
"unlinkedExecutionEvidence": ["ev-1", "ev-7"],
"canaryBatteries": { "absent": ["t-3"], "incomplete": ["t-9"], "failing": [] }
```

- **`unlinkedExecutionEvidence`** — `E:CMP`/`E:ENM` evidence naming no `trialId`.
  Those types assert a machine ran; without the link the ledger cannot say which
  run, and many rows behind one execution look identical to many rows behind
  none. Pass `trialId` when you file the evidence. Hand derivations (`E:PRF`),
  witnesses (`E:WIT`) and citations (`E:REF`, `E:RCL`, `E:AUT`) are **never**
  reported — they legitimately have no execution.

- **`canaryBatteries`** — trials whose verifier battery is `absent`,
  `incomplete` (one-directional) or `failing`. FRAME-VISION requires canaries in
  **both** directions: one known-good input the verifier must admit, one
  known-bad it must refuse. Accepting known-good alone proves the verifier says
  yes, never that it can say no.

**Both report only.** Nothing is demoted, nothing is voided. A gate would refuse
back-dated evidence, imports and citations; and the vision's inheritance rule —
a battery-less verifier making everything it proved `open` — would retroactively
unsupport every trial ever recorded. Record, measure, then decide.

**Expect your existing data in both lists.** Rows written before these fields
existed have no link and no battery, and that is the honest answer. Do not
backfill: a guessed link fabricates exactly the provenance the fields exist to
make truthful.

---

## 7. What the database now refuses outright (ADR-0029)

Reconciliation *detects*. For the evidence-existence half of C2, Postgres now
*prevents*: a deferred constraint trigger refuses a `VRF`/`DRV` claim with no
non-voided supporting evidence, and an `RFT` claim with nothing contrary.

It is **strictly weaker than the application gate** and is documented as a
backstop, never as the enforcement. It checks existence — never the evidence
grade, the strength floor, or the verification record — because a second
authority on what counts as evidence, written in PL/pgSQL, would drift from the
first in a way TypeScript could never see.

So these remain **detect-only**, and reconciliation is still the only thing that
finds them:

- a `VRF` claim with no verification record
- a `DRV` claim resting on `E:HEU` (real evidence, wrong grade)
- support below the claim's declared `minStrength`
- cycles, undisposed premises, quarantined premises

**If you write rows out of band** — fixtures, imports, ad-hoc scripts — insert
the claim and its evidence **in the same transaction**. The trigger is deferred
to commit precisely so that order works; it is a claim inserted *alone* at a
proved status that is refused.

**Existing deployments are not held hostage.** The check fires only when
`quality_status` is *becoming* gated, so legacy unsupported rows stay writable
and a correction (`→ OPN`) is never blocked.

---

## 8. Operating it

| | |
|---|---|
| **Enable enforcement** | `RECONCILE_ENFORCE_ENABLED=1` (default: off) |
| **Enable the scheduled worker** | `RECONCILE_WORKER_ENABLED=1` (default: off) |
| **Tick interval / budget** | `RECONCILE_WORKER_INTERVAL_MS=900000`, `RECONCILE_WORKER_BUDGET=10` |
| **Worker metrics** | `frame_reconcile_worker_runs_total{outcome}`, `frame_reconcile_worker_duration_seconds` |
| **Worker log event** | `reconcile.tick` (problems, skipped, findings, acted, durationMs) |
| **Metrics** | `frame_conformance_findings_total{law, rule, action}` |
| **Log event** | `conformance.finding` |
| **Audit rows** | `claim-audit-log`, `systemActor: "reconcile"` |

**A8 has now run** (v9.5.0). The detector is tested against eleven illegal states
written with raw SQL against real Postgres — around every gate, including several
states no request can produce — and a legally-built problem stays silent. So
enabling enforcement is now a defensible operator decision rather than a leap.

Two things to weigh before turning it on:

- It acts only on the **six** laws the derivation decides. The other nine are
  reported as unchecked and are unaffected either way.
- It still **detects after the fact**. A9's database backstops are what will make
  some of these states unstorable in the first place; until then enforcement
  repairs rather than prevents.

A useful rate, once reconciliation runs on a schedule:

```promql
sum by (law) (rate(frame_conformance_findings_total{action!="reported"}[24h]))
```

Rising divergence with a flat refusal rate means writes are getting in around the
gates — check `claims.write_path` for `'direct'`.
