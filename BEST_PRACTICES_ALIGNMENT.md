---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-13"
---

# Best-Practices Alignment Assessment — problem-studio

**Reference baseline**: `kb-api-design-clean-code.md` (2026-08-13), the
provenance-tracked knowledge base built from the doc-ray corpus (9 T4
practitioner sources; every KB claim cites a doc-ray sentence ordinal).
Facet labels (F1–F7) and section numbers (§2.x) below refer to that KB.
All corpus-derived practices are expert-practice claims (T4), not
empirically verified laws — alignment with them is a judgment call the
operator can overrule.

**Scope**: the repository at commit `fd09e2c` (working tree clean).
Evidence is `file:line` at assessment time.

**Verdict**: **Strongly aligned overall.** The repo implements several KB
practices at or beyond the level the sources describe (error envelope,
executable governance, boundary discipline, test gating). Three concrete
misalignments and two minor deviations are recorded below.

---

## 1. Where the implementation is aligned (with evidence)

### 1.1 API error contract — EXCEEDS the KB baseline (§2.4, Error Report pattern)

The KB's Error Report pattern asks for a machine-readable code plus a
human-readable message (Patterns for API Design, ords. 1583, 3694, 3697).
The implementation goes further:

- RFC 9457 `application/problem+json` envelope with stable machine fields:
  `code` (`ER:*`), `retryable`, typed `remediation` actions, structured
  `violations[]`, and `law` — `src/generated/errors.ts:1-80`,
  `src/generated/problem.ts:23-42`, governed by
  `docs/adr/0001-agent-actionable-error-envelope.md`.
- RFC 9457 is precisely what the KB's Gap 1 recommended importing as a
  T1-tier grounding; the repo adopted it before the KB existed.
- The envelope is *tested as a contract*: `test/openapi-error-contract.test.ts`
  asserts the OpenAPI projection stays aligned with the error registry, and
  `test/adr-error-factory-drift.test.ts` guards ADR↔factory drift.
- Framework 4xx errors are deliberately not masked as 500s
  (`src/generated/problem.ts:43-53`) — correct fault attribution.

### 1.2 Executable governance — aligned with §2.6 (APIOps)

The KB's governance mechanism is "convert the style guide into executable
rules run on every change" (Automating API Delivery, ords. 347, 2534).
The repo does this for its derived artifacts:

- CI (`.github/workflows/ci.yml`) runs: type-check build, coverage with a
  hard 90/90/90/90 floor (`vitest.config.ts:29-35`), Drizzle generation
  idempotency guard, NLP/LLM architecture guard, real-Postgres RLS proof,
  doc-drift guard, and four FRAME ontology/alignment drift guards.
- The CI file's own comment records *why* all gates run in one job (three
  gates disagreed during development) — a constraint-explaining comment of
  exactly the kind the KB endorses (Clean Code, ord. 4022).

### 1.3 Layering — aligned with §2.3 (Dependency Rule) at the domain level

`src/domain/**` imports nothing from `application/`, `generated/`,
`external-services/`, or `infrastructure/` (verified by import sweep).
High-level policy (frame-core state machines, verdict derivation, metrics)
is dependency-free, matching Clean Architecture ord. 2431.

### 1.4 Boundaries — aligned with §2.7

Third-party/external systems are wrapped exactly as the KB prescribes
(Clean Code ords. 2052, 1991, 2129): `src/infrastructure/` holds adapters
(`canonical-extractor.ts`, `owl-reasoner.ts`, `triplestore.ts`) plus an
explicit `external-circuit-breaker.ts`; `src/external-services/` provider
adapters have dedicated fixture-backed tests
(`test/external-services/provider-fixtures.test.ts`), which are the KB's
"learning tests / outbound expectation tests" in practice.

### 1.5 Ubiquitous language — aligned with §2.7

Domain vocabulary (frame, trial, claim, verdict, frontier, watch) is a
served, drift-guarded artifact (commit `24d520f`, FRAME vocabulary guards
in CI), and file/function names carry it (`src/domain/frame-core.ts`,
`deriveProblemVerdictFromClauses`). This is DDD ords. 1125/751 implemented
mechanically rather than aspirationally.

### 1.6 Testing — aligned with §2.6 test shape

143 test files against 81 src files; layered as unit / crud / routes /
integration / architecture / external-services, with an HTTP harness
(route tests through `buildApp()`), schema contract tests
(`test/schema.contract.test.ts`, `test/referential-contract.test.ts`), and
a real-database proof for the security-critical invariant (tenant RLS).
Coverage regression is a build break, not a warning.

### 1.7 Evolution bookkeeping — aligned with §2.5 definitions

Breaking changes are correctly *identified* and *documented*: the 3.0.0
entry in `CHANGELOG.md` names the incompatible change
(`progressMetric` → `progressMetrics`), states "no compatibility alias",
ties it to migration 0030, and states that old-shape writers are rejected
with the `ER:*` envelope. Keep-a-Changelog + semver, changelog↔package
version tied by the doc-drift guard (commit `d76af04`).

---

## 2. Misalignments

### M1 — No code-level lint/format layer (violates §2.6 and the repo's own CLAUDE.md)

There is no ESLint/Biome/Prettier configuration and no `lint`/`format`
script in `package.json`. The KB's strongest operational claim is that
style guides should be executable rules run on every change (Automating
API Delivery, ords. 347, 936, 2534) — the repo applies this rigorously to
*derived artifacts* (ontology, docs, DB generation) but not to the
TypeScript source itself. The repo's own `CLAUDE.md` ("Automated
formatting and linting") mandates it. `tsc` covers types, not style,
dead code, or import hygiene.
**Complexity to close: S** (add a linter config + CI step; no code rewrite
implied).

### M2 — No route↔spec parity guard (drift risk on the API contract, §2.6)

`src/generated/openapi.ts` (2,917 lines) and `src/generated/router.ts`
(49 lines) are maintained by hand as separate artifacts. The KB warns the
abstraction only retains value if the spec and implementation cannot
silently diverge (Mastering API Architecture, ords. 446, 718, 450).
`test/openapi.test.ts` asserts only the OpenAPI version string; the
error-contract test covers error-response projection; **no test asserts
that every router path/method exists in `openapi.paths` and vice versa**
(grep across `test/` found none). Application-layer routes
(`src/application/*/routes.ts`) widen the served surface further.
A one-file parity test closes the highest-leverage drift channel in the
API contract.
**Complexity to close: S.**

### M3 — Hard-cutover breaking changes on a multi-tenant surface (§2.5, KB Contradiction 1)

The repo has a SaaS control plane, tenant RLS, metering/quota, and
webhooks — i.e., it is built to have *external* consumers. Yet its
evolution policy is hard cutover: routes carry no version identifier
(`/studios`, `/questions` — `src/generated/router.ts:32-45`), and 3.0.0
removed the old `progressMetrics` shape with no compatibility alias or
parallel-run window. The KB documents this as a legitimate but *chosen*
position only when published as policy (Automating API Delivery,
ord. 1526); the lifecycle patterns for consumer-facing APIs are Version
Identifier + Two in Production + Limited Lifetime Guarantee (Patterns for
API Design, ords. 4549, 1822, 4963, 4997). The changelog documents breaks
*after the fact*, but consumers have no mechanism to select or survive a
version transition.
**This is the one strategic decision the operator should make explicitly**:
either (a) declare the API internal/single-consumer and record the hard-
cutover policy in an ADR, or (b) adopt a version identifier + deprecation
window before external tenants integrate. Complexity: XS for (a), M for (b).

---

## 3. Minor deviations

### D1 — Placeholder error `type` URIs

Every problem envelope emits `type: "https://errors.example/<class>"`
(`src/generated/problem.ts:31`, `:50`). RFC 9457 intends `type` to be a
stable, ideally resolvable identifier under a namespace the producer owns;
`errors.example` is the reserved documentation domain. Given ADR-0005 made
*evidence* resolvable, non-resolvable error types are an inconsistency.
Complexity: XS (constant swap + spec regeneration).

### D2 — Command-pipeline duplication across handlers (DRY, §2.3)

The auth → rate-limit → tenant → idempotency → validate → authorize
pipeline (~40 lines) repeats in all five command handlers
(`src/generated/handlers/commands/*.ts`, each 60–97 lines). The embedded
`CR9`/`CR29` comments show the cost the KB predicts: ordering fixes had to
be re-applied per handler (Pragmatic Programmer, ords. 900, 1028 —
changes should be localized). The KB's own Gap 2 records that
decomposition doctrine is contested, and explicit-per-handler pipelines
are a defensible operator choice — flagged as knowledge duplication, not
as a defect. Complexity if consolidated: S.

---

## 4. Not re-assessed here

`SURFACE_GAP_AUDIT.md` (2026-08-13) already covers implementation
*completeness* (watch/observation loop incomplete-major, GT-gates
incomplete-minor, etc.); this assessment covers *practice alignment* and
does not re-litigate those verdicts. `doc-hygiene-report.md` covers doc
freshness.

## 5. Summary table

| Facet (KB) | Verdict | Evidence anchor |
|---|---|---|
| Error contract (§2.4) | Aligned+ | `src/generated/errors.ts`, ADR-0001, contract tests |
| Governance automation (§2.6) | Aligned (artifacts) / **Misaligned (code lint — M1)** | `.github/workflows/ci.yml`; absent lint config |
| Spec-as-contract (§2.6) | **Partial (M2)** | `openapi.ts` vs `router.ts`, no parity test |
| Evolution/versioning (§2.5) | **Partial (M3)** | unversioned routes; 3.0.0 hard cutover; changelog |
| Dependency Rule (§2.3) | Aligned | clean `src/domain` import graph |
| Boundaries (§2.7) | Aligned | `src/infrastructure/*`, circuit breaker, fixture tests |
| Ubiquitous language (§2.7) | Aligned | vocabulary served + drift-guarded |
| Testing shape (§2.6) | Aligned | 143 test files, layered, 90×4 hard gate |
| Naming/comments (§2.2) | Aligned | intention-revealing names; why-comments |
| DRY/orthogonality (§2.3) | Minor deviation (D2) | repeated handler pipeline |

---

## 6. Remediation record — 2026-08-13 (v3.1.0)

All five findings were remediated test-first in the same session (task
`task-1786636724124-bpfx`); every fix carries a regression guard. Suite
state after remediation: 146 test files / 933 tests passing, coverage
98.1% statements / 90.31% branches / 98.6% functions (90×4 gate green),
`tsc` clean, doc-drift green, lint gate 0 errors.

| Finding | Status | Fix | Regression guard |
|---|---|---|---|
| M1 lint layer | **Closed** | `biome.json` (correctness rules, formatter off), `npm run lint`, exact-pinned `@biomejs/biome`, CI step; 4 pre-existing error-level findings fixed | `test/architecture/lint-gate.test.ts` |
| M2 spec parity | **Closed** | Bidirectional route↔spec parity test over ~270 operations (zero drift found on adoption) | `test/openapi-parity.test.ts` |
| M3 evolution policy | **Closed (option a)** | ADR-0006 versioned-hard-cutover policy for pinned consumers, machine-visible as `info.x-evolution-policy`; spec version now pinned to package version (caught real 3.0.0/3.0.1 drift) | `test/architecture/evolution-policy.test.ts` |
| D1 error type URIs | **Closed** | `type: "/errors/<class>"` (path-absolute, origin-resolvable) + `GET /errors/{error_class}` serving the ADR-0001 registry row; `about:blank` for non-registry framework titles | `test/errors.type-resolvable.test.ts` |
| D2 pipeline duplication | **Closed** | `src/generated/middleware/commandPipeline.ts` — single representation of the command pipeline; five handlers refactored onto it | `test/unit/command-pipeline.test.ts` (12 cases) |

Residual, deliberately kept: 19 lint findings at warning level (unused
variables, banned types, import-type style — several in files that were
mid-edit by a concurrent task at remediation time); the gate blocks at
error level. `noThenProperty` is disabled globally because `remediation.then`
is a shipped ADR-0001 contract field the linter cannot rename.
