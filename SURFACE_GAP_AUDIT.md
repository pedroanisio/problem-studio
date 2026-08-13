---
title: Surface-Gap Audit — problem-studio
commit: 6af8fde4c08c621dfdc9b3af571956cdf433e871
audited_at: 2026-08-13
auditor: surface-gap-audit (skill)
artifact_kind: audit_report
disclaimer: >
  This document is a forensic classification, not a source of truth. Every
  verdict herein is tied to file:line evidence captured at audit time and is
  valid only with respect to that evidence. Statements not directly supported
  by quoted source, a resolvable path, or a reproducible command are invalid
  and must be treated as removed. Operational definitions of `fake`, `stub`,
  `placeholder`, `incomplete`, `missing`, `misleading`, and `unverifiable` are
  per the surface-gap-audit skill specification — they are not legal,
  contractual, or moral judgments about the codebase or its authors. Any
  premise or claim in this report not backed by a real logical definition or
  verifiable reference may be invalid, erroneous, or a hallucination; reject
  it on those grounds without prejudice to the rest of the report. Re-run the
  audit against current code before acting on any verdict; gaps may be closed,
  surface may have moved, evidence may have aged out.
generated_by: "Claude Fable 5 via Claude Code (surface-gap-audit skill)"
date: "2026-08-13"
project_disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
---

# Surface-Gap Audit — problem-studio

**Question audited:** does the problem-studio codebase implement the behavioral
model reconstructed in `expectation.md` (the FRAME ontology reading: Problem
aggregate, Claim/Direction lifecycles, ProposedTrial→Trial, gates GT-1..GT-5,
Evidence/Verification separation, Watch/Observation/Resumption loop, event
model)?

## 1. Audit metadata

- **Repository**: `/home/admin/codebases/ktree-reasoning/problem-studio`
- **Commit / branch**: `6af8fde` on `main` (working tree clean except untracked `expectation.md`)
- **Audit date**: 2026-08-13
- **Auditor**: surface-gap-audit skill
- **Scope**: Each behavioral promise in `expectation.md` was treated as a
  documented-capability surface element (Phase 4 of the skill) and resolved
  into the implementation: `src/generated/db/schema.ts` (persistence),
  `src/domain/frame-core.ts` (domain laws), `src/application/crud/*`
  (validation + routing), `src/application/frontier.ts`,
  `src/application/frame/*` (derived read models), `src/generated/outbox.ts` +
  `src/generated/webhooks/worker.ts` (event model), `src/generated/router.ts`.
  **Excluded**: the codebase's full public surface (≈48 CRUD entities × 5
  operations plus RDF/reasoning/tenancy/import/evaluation routes) was NOT
  exhaustively audited — only the elements expectation.md speaks to.
  `expectation.md` itself models `frame(4).owl`, which is not in this
  repository; the audit takes expectation.md's reading of the ontology as
  given and audits code against it.
- **Tools used**: ripgrep/grep, direct file reads, the repository's own test
  suite (run earlier this session at this commit: 844 passed / 6 skipped,
  Phase-2 suites 18 passed, Postgres RLS suite 3 passed / 1 skipped).
- **Surface-element count**: 21
- **Counter-of-record**: manual enumeration

## 2. Executive verdict

Of 21 behavioral promises extracted from expectation.md, 16 are `real`, 4 are
`incomplete`, and 1 is `missing`; severities are 1 `major`, 4 `minor`, 16
`n/a`. The three highest-severity findings are: (1) the Watch/Observation/
Resumption loop's automation — `monitorWatches` computes the promised
frontier/verdict/fact deltas but has zero production callers, so observations
never flip a watch to `triggered` or apply deltas; (2) the gate protocol —
GT-1..GT-5 records exist but carry no `trialId` and nothing enforces gates
before execution; (3) the `Verification` entity — recordable but never
consulted by the VRF gate, which is evidence-grade-based. The entity families,
all code taxonomies (quality statuses, frontier statuses, trial outcomes, gate
codes, watch triggers/effects/statuses, problem verdicts), and the enforced
laws (legal claim states, Verification Law C2, claim-DAG acyclicity,
frontier derivation with Blocking→FR:DED / Partial→FR:BLK, verdict
derivation and judgment-verdict gates, TO:FAL discipline, supersession,
transition audit with mandatory agent provenance) all exist and are wired
into the live request path. Overall posture: the at-rest model and the
per-write laws map to expectation.md nearly one-to-one; the gaps are
concentrated in cross-entity *automation* (the standing-monitor loop) and in
the explicit transition relation, which expectation.md itself defers to a
future formal layer.

## 3. Surface inventory with verdicts

All rows are domain `docs/promise` (the audited surface is expectation.md's
promise set). Sorted severity-descending; `real` rows last.

| # | Domain | Element | Kind | Declared at | Implementation at | Verdict | Severity |
|---|---|---|---|---|---|---|---|
| 1 | docs/promise | Watch/Observation/Resumption automated loop (halt → watch → observe → fire → resume) | workflow | expectation.md:613–701 | src/domain/frame-core.ts:725 (derivation only) | incomplete | major |
| 2 | docs/promise | Gates GT-1..GT-5 as pass/halt decision points attached to a Trial | protocol | expectation.md:375–411 | src/generated/db/schema.ts:1678 | incomplete | minor |
| 3 | docs/promise | Verification record as the precondition for VRF (`Verification verifies Claim`) | law | expectation.md:466–515 | src/application/crud/factory.ts:817 | incomplete | minor |
| 4 | docs/promise | Domain-semantic event vocabulary (GatePassed, WatchTriggered, ProblemResumed, …) | event | expectation.md:821–844 | src/application/crud/factory.ts:907 | incomplete | minor |
| 5 | docs/promise | Explicit transition relation T:(State, Event) → State′ | contract | expectation.md:860–871 | not resolvable | missing | minor |
| 6 | docs/promise | Problem as process aggregate owning all FRAME collections | aggregate | expectation.md:173–210 | src/generated/db/schema.ts:479; src/application/frame/dossier.ts:44 | real | n/a |
| 7 | docs/promise | Claim lifecycle states ASR/CNJ/DRV/OPN/RCL/RFT/UNK/VRF + legal-state law | state machine | expectation.md:220–263 | src/generated/db/schema.ts:68; src/domain/frame-core.ts:184 | real | n/a |
| 8 | docs/promise | Direction/frontier lifecycle FR:UNT/VIA/PRM/BLK/DED/RTY incl. unblock + retry | state machine | expectation.md:271–311 | src/generated/db/schema.ts:199; src/domain/frame-core.ts:542 | real | n/a |
| 9 | docs/promise | ProposedTrial → Trial (`executesProposal`; intent ≠ execution record) | relation | expectation.md:314–342 | src/generated/db/schema.ts:1649 | real | n/a |
| 10 | docs/promise | Trial anatomy: agent, strategy, operator, outcome, failureMode, dischargesDirection, supersedes | entity | expectation.md:345–368, 599–609 | src/generated/db/schema.ts:1632–1676 | real | n/a |
| 11 | docs/promise | TrialOutcome TO:SOL/PAR/FAL/DEF/SUP/EXC + FailureMode discipline | taxonomy+law | expectation.md:63–72 | src/generated/db/schema.ts:197; src/domain/frame-core.ts:553 | real | n/a |
| 12 | docs/promise | Trials/obstructions transform the frontier (Blocking→FR:DED, Partial→FR:BLK; F(t+1)=update(F(t),Trial)) | derivation | expectation.md:419–459 | src/domain/frame-core.ts:504–551; src/application/frontier.ts:119 | real | n/a |
| 13 | docs/promise | Evidence ≠ truth: supports/refutes vs verification; VRF gated by evidence law | law | expectation.md:466–515 | src/domain/frame-core.ts:262; src/application/crud/factory.ts:350 | real | n/a |
| 14 | docs/promise | Finding testsClaim + supportedByEvidence, between trial and claim re-evaluation | entity | expectation.md:522–557 | src/application/crud/entities.ts:502–527 | real | n/a |
| 15 | docs/promise | Dispute → ClaimCorrection → ClaimResolution loop | workflow | expectation.md:563–595 | src/application/crud/entities.ts:570, 1148, 1183 | real | n/a |
| 16 | docs/promise | Append/new-version semantics over mutating history (supersedes, audit, archive) | invariant | expectation.md:599–609 | src/generated/db/schema.ts:1656; src/application/crud/factory.ts:687–716 | real | n/a |
| 17 | docs/promise | Problem verdict machine (V:SOL/RUV/IMP/ENC/OPN/UNA), terminal vs non-terminal, derived + gated | state machine | expectation.md:152–166 | src/domain/frame-core.ts:341, 442; src/application/crud/factory.ts:397, 534 | real | n/a |
| 18 | docs/promise | StructuralScan targeting the six S-layers (S:O/A/R/C/I/M) | entity | expectation.md:20–28 | src/generated/db/schema.ts:1705; src/domain/frame-core.ts:83 | real | n/a |
| 19 | docs/promise | FrameSession as attack-run container (FL-0..4, TM-1..6, resumption link) | entity | expectation.md:707–718 | src/generated/db/schema.ts:1368–1402 | real | n/a |
| 20 | docs/promise | BreakthroughClassification of an executed Trial, gated by BCP rules | entity+law | expectation.md:192 | src/domain/frame-core.ts:606; src/application/crud/entities.ts:1085 | real | n/a |
| 21 | docs/promise | Agent as first-class actor (trials, claims, verifications, transitions) | entity | expectation.md:53 | src/generated/db/schema.ts:519; src/application/crud/factory.ts:695 | real | n/a |

## 4. Findings detail

### 4.1. Watch/Observation/Resumption automated loop — incomplete (major)

**Verdict**: incomplete
**Severity**: major
**Surface declaration**: `expectation.md:613–701` — the "long-lived loop": a
halted problem holds WatchConditions; an external Observation fires a watch,
whose effect changes knowledge or the frontier, producing a Resumption and a
new scan.
**Implementation location**: `src/domain/frame-core.ts:725` (derivation);
`src/application/crud/entities.ts:590–635` (persistence).

**Evidence**:

```text
$ grep -rn 'monitorWatches' src --include='*.ts'
src/domain/frame-core.ts:725:export function monitorWatches(input: { watches: MonitorWatch[]; ... }): {
# definition only — no production caller. Callers exist only in
# test/unit/frame-core.test.ts and test/application/frame-archive.hadamard.test.ts.
```

```ts
// src/domain/frame-core.ts:725-730 — the promised deltas ARE computed here:
export function monitorWatches(input: { watches: MonitorWatch[]; observations?: MonitorObservation[] }): {
  triggered: MonitorDelta[];
  frontierDeltas: Array<{ directionId: string; status: string; basis: string }>;
  verdictDeltas: Array<{ claimId?: string | null; verdict: ProblemVerdict; basis: string }>;
  factDeltas: Array<{ factId: string; provisional?: boolean; refuted?: boolean; basis: string }>;
```

What is real: `watch_conditions`, `observations`, `resumptions` tables with
exactly the promised trigger kinds, effects, and statuses
(`src/generated/db/schema.ts:209–225`), observation writes rejected below
E:REF/E:CMP evidence (`src/application/crud/entities.ts:626–632`),
`frame_sessions.resumption_id` (`src/generated/db/schema.ts:1388`), and
`monitorWatches` implementing deterministic firing with the Verification-Law
floor. What is absent: no route, worker, or hook invokes `monitorWatches`;
creating an Observation does not set its watch's `status` to `triggered`; the
computed frontier/verdict/fact deltas are never applied to `directions`,
`problems`, or `facts` by any production path.

**Signals matched**: `incomplete` AST condition 1 (the contract enumerates a
propagation pipeline; only the persistence + pure-derivation subset is
implemented); dead-callable check (exported function with test-only callers).

**Guards considered**: G5 (test fixture — ruled out: `monitorWatches` is
production source in `src/domain`); G9 (deliberate pass-through — ruled out:
the vocabulary doc, `static/refs/human-readable/frame-vocabulary.md:294`,
documents it as the living monitor's firing mechanism); G12 (feature flag —
ruled out: no flag gates it).

**Tie-break applied**: `incomplete` vs `missing` — the element partially
exists (entities + derivation), so `incomplete` per the definitions;
`missing` would require the surface to be unresolvable.

**Remediation classification**: wire-up

### 4.2. Gates GT-1..GT-5 as pass/halt decision points attached to a Trial — incomplete (minor)

**Verdict**: incomplete
**Severity**: minor
**Surface declaration**: `expectation.md:375–411` — `Trial └── GateRecord
(GT-1..GT-5)` modeled as explicit pass/halt gateways before execution.
**Implementation location**: `src/generated/db/schema.ts:1678`.

**Evidence**:

```ts
// src/generated/db/schema.ts:1678-1692 — gate_records: problem/session/clause-scoped, no trialId
export const gateRecords = pgTable(
  "gate_records",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull()...,
    problemId: text("problem_id").notNull().references(() => problems.id, ...),
    sessionId: text("session_id").references(() => frameSessions.id, ...),
    clauseId: text("clause_id").references(() => clauses.id, ...),
    gate: gateCode("gate").notNull(),        // "GT-1".."GT-5"
    tool: toolClass("tool").notNull(),
    query: text("query").notNull(),
    result: text("result").notNull(),
    producesEvidence: evidenceType("produces_evidence"),
```

What is real: the `gate_code` enum GT-1..GT-5 (`schema.ts:205`), full CRUD
(`entities.ts:1045–1063`), the documented firing order
(`static/refs/human-readable/frame-vocabulary.md:282`), and
`attack_plans.plannedGates` as the plan layer. What is absent: the
`Trial → hasGateRecord` edge (no `trialId` column), and no enforcement that
any gate passed before a Trial row is accepted — `entities.ts:962–1042`
imposes no gate precondition. Note expectation.md:409 itself concedes strict
sequencing "cannot be established from this OWL alone"; the severity reflects
that hedge.

**Signals matched**: `incomplete` AST condition 4 (documentation lists
before-execution gating; body implements recording only).

**Guards considered**: G8 (record-keeping as the actual contract — partially
applies, which is why the verdict is not `misleading`; the missing trial edge
keeps it `incomplete`); G13 (experimental tag — not present).

**Tie-break applied**: `misleading` vs `incomplete` — the records do what
their name says (audit trail); only a subset of the promised association and
gating exists → `incomplete`.

**Remediation classification**: complete

### 4.3. Verification record as the precondition for VRF — incomplete (minor)

**Verdict**: incomplete
**Severity**: minor
**Surface declaration**: `expectation.md:466–515` — "Verification ── verifies
──→ Claim … trusted knowledge exists only **after verification**"; the flow
Evidence → Verification → VRF.
**Implementation location**: `src/application/crud/factory.ts:817`.

**Evidence**:

```ts
// src/application/crud/factory.ts:817-819 — the VRF gate consults evidence rows, never verifications
if (entity.name === "Claim" && ["VRF", "RFT", "DRV"].includes(String(data.qualityStatus))) {
  await enforceClaimEvidenceLaw(id, data.qualityStatus as QualityStatus);
}
// factory.ts:350-360: enforceClaimEvidenceLaw selects from `evidence` only;
// the only reference to `verifications` in the factory is the FK label map (factory.ts:172).
```

What is real: the `verifications` table and CRUD
(`entities.ts:482–500`, agent + method + result + reproducibility), and an
enforced Verification Law — `assertClaimEvidenceConsistency`
(`frame-core.ts:262–278`) blocks VRF without ≥medium evidence, RFT without
E:CTR, DRV without derivation, on create and update
(`factory.ts:646–647, 813–819`). What is absent: no code path requires (or
even reads) a `verifications` row when a claim moves to VRF. The project's
own canonical doc (`static/refs/human-readable/frame-vocabulary.md:296`)
defines the *enforced* law as the evidence-grade rule, so the code is
internally consistent; against expectation.md's stricter reading the
verification-record edge is unenforced.

**Signals matched**: `incomplete` AST condition 1 (promised precondition set
implemented as a strict subset — evidence grades yes, verification record no).

**Guards considered**: G8 (contract-is-the-constant — partially applies via
the vocabulary doc's narrower definition; noted, but the audited promise is
expectation.md's); G13 — not present.

**Tie-break applied**: none — single candidate verdict.

**Remediation classification**: complete

### 4.4. Domain-semantic event vocabulary — incomplete (minor)

**Verdict**: incomplete
**Severity**: minor
**Surface declaration**: `expectation.md:821–844` — an event model capturing
`ProblemOpened, ClaimAsserted, …, GatePassed, TrialStarted, TrialCompleted,
…, WatchCreated, WatchTriggered, ProblemResumed`.
**Implementation location**: `src/application/crud/factory.ts:907`.

**Evidence**:

```ts
// src/application/crud/factory.ts:907, 1019, 1055 — events are entity-grain, not transition-grain
await enqueueEvent(`${entity.name}Created`, payload, req.tenant?.tenantId ?? null);
...
await enqueueEvent(`${entity.name}Updated`, payload, req.tenant?.tenantId ?? null);
...
await enqueueEvent(`${entity.name}Deleted`, { id }, req.tenant?.tenantId ?? null);
```

What is real: a transactional outbox (`src/generated/outbox.ts`,
`events_outbox` at `schema.ts:2147`), durable per-mutation events for every
FRAME entity, a webhook worker that fans pending events out with retries
(`src/generated/webhooks/worker.ts:50–66`), plus claim state-transition
history in `claim_audit_log` with mandatory `changedByAgentId`
(`factory.ts:695–713`). Most promised events have a CRUD-grain equivalent
(TrialCompleted ≈ TrialCreated since a Trial row is the completed execution
record; ProblemResumed ≈ ResumptionCreated; ClaimVerified ≈ ClaimUpdated +
audit row). What is absent: transition-semantic names, and `WatchTriggered` /
`GatePassed` have no emitter at all — `WatchTriggered` cannot exist while
finding 4.1 stands.

**Signals matched**: `incomplete` AST condition 1 (enumerated event kinds;
strict subset expressible).

**Guards considered**: G6 (generated code — the factory is operator-owned per
project memory; guard not applicable to the verdict either way); G8 (the
CRUD-grain naming is a deliberate uniform contract — accepted as mitigation,
reflected in `minor` severity).

**Tie-break applied**: `incomplete` vs `real` — the promise enumerates
specific transition events, two of which are unrepresentable; fail-closed on
consumer-facing surface → `incomplete`.

**Remediation classification**: promote-experimental

### 4.5. Explicit transition relation T:(State, Event) → State′ — missing (minor)

**Verdict**: missing
**Severity**: minor
**Surface declaration**: `expectation.md:860–871` — "What's missing is
principally the explicit transition relation … I would make that transition
model the next formal layer of FRAME."
**Implementation location**: not resolvable.

**Evidence**:

```ts
// src/domain/frame-core.ts:184-189 — legality of STATES is enforced; no transition matrix exists
export function isLegalClaimState({ qualityStatus, lifecyclePhase }: ClaimState): boolean {
  if (qualityStatus === "UNK") return lifecyclePhase === "ACT";
  if (qualityStatus === "OPN") return lifecyclePhase === "ACT" || lifecyclePhase === "SUP";
  if (qualityStatus === "RFT") return lifecyclePhase === "SUP";
  return true;
}
// factory.ts:687-716 audits transitions (previousState → newState + agent) but
// permits ANY legal-state-to-legal-state move; no (from, event, to) relation is declared.
```

Grep for a transition table/guard (`allowedTransitions`, `canTransition`,
`from.*to.*state` over `src/`) resolves to nothing. Note: expectation.md
itself frames this as the *next* formal layer, not as something the OWL (or
therefore the current code) already contains — the verdict records the gap
without treating it as a broken promise; hence `minor`.

**Signals matched**: `missing` (declared capability with no resolvable
implementation).

**Guards considered**: G13-analog (the promise is explicitly future-scoped in
its own source — severity shifted down; verdict unchanged, as the taxonomy
requires).

**Tie-break applied**: `missing` > all — nothing to classify below it.

**Remediation classification**: implement

## 5. Methodology

- **Scanned**: `src/domain/`, `src/application/crud/` (entities.ts,
  factory.ts, register.ts), `src/application/frontier.ts`,
  `src/application/frame/` (vocabulary.ts, dossier.ts),
  `src/application/frame-archive.ts` (surveyed), `src/generated/db/schema.ts`
  (enums + problems, claims-adjacent, proposed_trials, directions,
  resumptions, trials, gate_records, structural_scans, frame_sessions
  definitions), `src/generated/router.ts`, `src/generated/outbox.ts`,
  `src/generated/webhooks/worker.ts`, `src/generated/buildApp.ts` (route
  registration), `static/refs/human-readable/frame-vocabulary.md` (canonical
  law definitions). **Excluded**: RDF/reasoning/tenancy/import/evaluation/
  papers routes, middleware internals, tests (consulted only as caller
  evidence, never as surface).
- **Key commands**: `grep -n -E 'pgEnum|pgTable' src/generated/db/schema.ts`;
  `grep -rn '<fn>' src --include='*.ts'` for each frame-core export
  (`deriveFrontier`, `trialToFrontierStatus`, `monitorWatches`,
  `assertClaimEvidenceConsistency`, `isLegalClaimState`,
  `problemVerdictErrors`, `deriveProblemVerdictFromClauses`,
  `trialHistoryErrors`, `breakthroughClassificationErrors`,
  `assertStableAtSessionBoundary`, `assertClaimDagAcyclic`, `enqueueEvent`);
  targeted reads of every file:line cited in §3/§4.
- **Dynamic evidence**: full test suite executed at this commit earlier in
  this session (`make test`: 844 passed / 6 skipped; `make test-phase2`: 18
  passed; `make test-postgres-rls` against the compose Postgres: 3 passed /
  1 skipped). No build steps were required; no source files were modified.
- A second auditor applying the same skill to commit `6af8fde` should
  reproduce this verdict distribution within ±2 elements.

## 6. Limitations

- **`frame(4).owl` not in repo** — expectation.md interprets an ontology file
  this audit could not inspect. If expectation.md misreads the OWL, rows here
  inherit that misreading. Resolve by adding the OWL to the repo and diffing
  its axioms against the schema enums. Worst case: promises audited here are
  not the ontology's actual promises (report validity, not code quality).
- **#1 (watch loop)** — static analysis cannot exclude an out-of-repo
  consumer (cron, external worker) calling `monitorWatches` via the package.
  Resolve by confirming no external deployment imports it. Worst case stands
  as reported: the loop never fires in production.
- **`assertStableAtSessionBoundary`** (`frame-core.ts:251`) is likewise
  defined + unit-tested with no production caller. It is not an
  expectation.md promise (expectation.md never mentions session-boundary
  stability), so it is recorded here rather than in §3: the same wire-up
  posture as finding 4.1 applies to it.
- **Full public surface unaudited** — the ~48-entity CRUD surface, RDF/
  reasoning routes, and tenancy admin surface were out of scope; verdicts here
  say nothing about them.
- **BPMN/statechart artifacts** (expectation.md:791–819) are modeling-language
  recommendations for documentation, not code surface; they were not scored.
  The statechart *content* is partially present as enums + legal-state
  predicates; a BPMN process artifact does not exist in the repo.

## 7. Appendix: counted summaries

**A. Verdicts by Domain.**

| Domain | real | fake | stub | placeholder | incomplete | missing | misleading | unverifiable | Total |
|---|---|---|---|---|---|---|---|---|---|
| docs/promise | 16 | 0 | 0 | 0 | 4 | 1 | 0 | 0 | 21 |

**B. Severity by Domain.**

| Domain | blocker | major | minor | cosmetic | n/a | Total |
|---|---|---|---|---|---|---|
| docs/promise | 0 | 1 | 4 | 0 | 16 | 21 |

**C. Documented promises check.**

| Promise (from expectation.md) | Source | Surface element matched | Verdict | Severity |
|---|---|---|---|---|
| Watch/Observation/Resumption automated loop | expectation.md:613–701 | #1 | incomplete | major |
| Gates GT-1..5 as pass/halt gateways on Trial | expectation.md:375–411 | #2 | incomplete | minor |
| Verification record gates VRF | expectation.md:466–515 | #3 | incomplete | minor |
| Transition-semantic event names | expectation.md:821–844 | #4 | incomplete | minor |
| Explicit transition relation T | expectation.md:860–871 | #5 (none — surface gap) | missing | minor |
| Problem as aggregate root | expectation.md:173–210 | #6 | real | n/a |
| Claim lifecycle states + legality | expectation.md:220–263 | #7 | real | n/a |
| Direction/frontier lifecycle | expectation.md:271–311 | #8 | real | n/a |
| ProposedTrial → Trial | expectation.md:314–342 | #9 | real | n/a |
| Trial anatomy | expectation.md:345–368 | #10 | real | n/a |
| TrialOutcome + FailureMode | expectation.md:63–72 | #11 | real | n/a |
| Trials transform the frontier | expectation.md:419–459 | #12 | real | n/a |
| Evidence ≠ truth (evidence law) | expectation.md:466–515 | #13 | real | n/a |
| Finding between trial and claim | expectation.md:522–557 | #14 | real | n/a |
| Dispute/Correction/Resolution | expectation.md:563–595 | #15 | real | n/a |
| Append-only supersession | expectation.md:599–609 | #16 | real | n/a |
| Problem verdict machine | expectation.md:152–166 | #17 | real | n/a |
| StructuralScan S-layers | expectation.md:20–28 | #18 | real | n/a |
| FrameSession container | expectation.md:707–718 | #19 | real | n/a |
| BreakthroughClassification | expectation.md:192 | #20 | real | n/a |
| Agent as first-class actor | expectation.md:53 | #21 | real | n/a |

## 8. Reproducibility

- Commit: `6af8fde4c08c621dfdc9b3af571956cdf433e871`
- Working-tree dirty: no (one untracked file: `expectation.md`)
- Files audited: 15
- Total LOC scanned: ~9,000
- Audit duration: ~15 minutes wall clock

## 9. Remediation record — 2026-08-13

Sections 1–8 are the point-in-time audit at commit `6af8fde` and are left
unmodified. All five findings were subsequently closed via TDD in the same
working tree (see `CHANGELOG.md` → Unreleased 2026-08-13 for the change list
and migration guidance). Verification at close: full suite 878 tests green,
coverage 90/90/90/90 thresholds met, Postgres RLS suite green on the migrated
schema, all `make check` guards green.

| # | Finding | Outcome | Closed by |
|---|---|---|---|
| 1 | Watch/Observation/Resumption automated loop | **fixed** | `fireWatch` in `src/application/crud/factory.ts` — observation create fires the watch atomically (status flip, frontier/fact deltas, law-checked verdict deltas, `WatchTriggered` event); `test/routes/watch-firing.test.ts` |
| 2 | Gates GT-1..5 as decision points on a Trial | **fixed** | `gate_records.trial_id` (+FK/index, migration `drizzle/0029_clear_komodo.sql`); GT-3 enforced before `V:SOL` on recompute, PATCH, and watch paths; `test/routes/gate-protocol.test.ts` |
| 3 | Verification record as VRF precondition | **fixed** | `assertClaimVerificationConsistency` wired into the claim evidence law; loader mints import-provenance verifications; `test/routes/verification-record-law.test.ts` |
| 4 | Domain-semantic event vocabulary | **fixed** | `ClaimTransitioned`, `WatchTriggered`, `ProblemVerdictChanged` outbox events. `GatePassed` deliberately realigned to the existing `GateRecordCreated` (pass/fail of a gate result is not mechanically judgeable — documented in `CHANGELOG.md`) |
| 5 | Explicit transition relation T:(State, Event) → State′ | **fixed** | `CLAIM_QUALITY_TRANSITIONS` + `claimTransitionErrors` (ADR-0003), enforced at the write path and served at `GET /frame/vocabulary`; `test/unit/claim-transition-matrix.test.ts` |

The §6 limitation on `assertStableAtSessionBoundary` (unwired) was also
closed: session close (PATCH or born-closed create) now rejects transient
`VRF×CTD` claims (422).
