---
title: "ADR-0032: Contracts That Cannot Drift Quietly (v9.9.0)"
status: accepted
date: "2026-08-15"
deciders: ["operator", "FRAME maintainers"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5 (1M context) via Claude Code"
  date: "2026-08-15"
---

# ADR-0032: Contracts That Cannot Drift Quietly (v9.9.0)

| | |
|---|---|
| **Status** | Accepted — additive contract change; no behaviour removed |
| **Date** | 2026-08-15 |
| **Scope** | `src/application/crud/entities.ts`, `register.ts` (10 newly declared read fields); `src/domain/law-parity.ts` (`AUDIT_EXEMPT_BLOCKS`); `scripts/emit-spec-release.mjs`; `.github/workflows/release.yml`; four new `test/architecture/` guards; cross-repo: `frame-sdk/tools/spec-sync/freshness.ts` + `.github/workflows/validate.yml` |
| **Reported by** | `drift-risk-map.md` — findings #4, #5, #6, #7, all HIGH |
| **Builds on** | [ADR-0031](./0031-guards-that-run.md) (the CRITICAL half), [ADR-0026](./0026-audit-completeness-and-conformance-derivation.md), [ADR-0028](./0028-parity-guard-and-adversarial-bypass.md) §2.4, [ADR-0018](./0018-self-service-identity.md) |

## 1. Four findings, one question

ADR-0031 closed the CRITICAL findings, which shared the shape *a guard that does
not run*. The HIGH findings share a different one, and it is subtler:

> **A guard that runs, passes, and checks less than its name says.**

Each of these was live and green. None of them was wrong; each was narrower than
the claim it appeared to support.

### D1 — The SDK pin tripwire skipped in the SDK's CI (#4)

`frame-sdk` pins this service by tag and sha and has a tripwire that fails when
the pin lags the server's latest release. It read `../problem-studio/.git`, and
the two repos are separate checkouts — so in the SDK's own CI it **skipped**.
Present where a human was already looking, absent where an unattended lag
happens.

Compounding it: nothing in this repository's release path signalled the SDK at
all. A backend release was a manual prompt to re-pin.

### D2 — pg-mem's divergence, in the direction nobody guards (#5)

That pg-mem models no triggers, RLS, FK or CHECK is documented and compensated
(ADR-0031 put the real-Postgres proofs back in CI). The unguarded direction is
the opposite one: `src/generated/db.ts` reads `globalThis.__SPECFORGE_POOL__`
once, at module evaluation. A test that statically imports anything reaching it
binds the drizzle singleton to the fallback localhost DSN **before** the harness
can inject pg-mem — and on a developer machine that DSN usually resolves, so
every query then succeeds against the wrong database. One session lost roughly
forty minutes to a column that "did not exist".

The rule was written in a memory note, which is the weakest possible form of a
guard.

### D3 — The published read contract omitted ten fields the server sends (#6)

`serializeRow` returns every non-null column of the row. The read schema is the
create schema plus `serverReadFields`. Anything outside that union is sent by the
service and absent from the contract — and generated consumer schemas are
NON-STRICT, so the field is not rejected, it **disappears**. The consumer gets a
clean, well-typed object with a fact missing.

The audit expected one or two such fields. There were ten: `tenantId` on all 46
entities, the four Phase-0 dedup outputs on `Claim` and `Fact`,
`Work.externalId`, the three `Quotation` resolution fields, and
`FrameSession.revalidatedAt`. The existing guards pin fields BY NAME, so they
covered what someone thought to pin — which is the definition of a guard that
cannot catch the next one.

### D4 — Audit parity asked about files, not branches (#7)

`auditParityViolations()` asks whether a FILE that moves epistemic state ever
mentions `recordSystemClaimMutation`. A file that audits in one branch and not
another passes. That is exactly how A5's quarantine action shipped unaudited
(ADR-0028 §2.4) — caught by a behavioural test, not by the guard.

## 2. Decisions

### 2.1 A release publishes the contract; the tripwire reads it from anywhere

`.github/workflows/release.yml` fires on `v*`, starts the built server against a
Postgres service, captures the **served** `/openapi.json` (the static module is
missing every injected route), and attaches it plus a `spec.meta.json` in the
SDK's exact field order to the GitHub release.

`scripts/emit-spec-release.mjs` refuses to emit when the tag, `package.json` and
`info.version` disagree. A release artifact that contradicts its own tag is worse
than none: it makes a false statement authoritative, and the SDK's comparison is
against the latest tag.

On the SDK side, `resolveLatestRelease()` reads a sibling checkout when there is
one and the **remote** when there is not, so the tripwire runs in CI. And
`unreachable` is now distinct from `no releases`:

| source answered | tag | outcome |
|---|---|---|
| local / remote | matches pin | `fresh` |
| local / remote | newer than pin | `lagging` |
| local / remote | none published | `fresh` (nothing to lag behind) |
| **unreachable** | — | **`unknown`** |

`REQUIRE_PIN_FRESHNESS=1`, set on the SDK's `test` gate, makes `unknown` a
failure. Collapsing it into `fresh` is precisely how a network guard passes
forever without ever comparing anything.

### 2.2 The binding order is mechanical, not a note

`test/architecture/harness-binding-order.test.ts` walks the static import graph
of every test that uses the harness and fails if any of them reaches
`src/generated/db.ts`. Type-only imports are excluded — they are erased before
the module loads, so counting them would fire on provably safe files, and a guard
with false positives collects exemptions until it means nothing.

The fix for a violation is a dynamic `await import()` in the test body, which
runs after the pool is bound. The guard also pins the harness's own ordering:
bind `__SPECFORGE_POOL__`, then import `buildApp`.

### 2.3 The contract admits everything the service sends

Ten fields declared, and a rule that closes the class rather than the instance:

> returned ⊆ declared ∪ declared-unpublished

`tenantId` is declared centrally in `register.ts` because it comes from the
column, not from any entity's decision — 46 copies of the same statement is a
mirror waiting to drift. The reverse direction is checked too: a declared
property that is neither a column nor a known derived field is the contract
promising something no read can produce.

The `UNPUBLISHED_COLUMNS` list is empty and should stay that way. The alternative
to declaring a returned field is not returning it.

The rule is static, so its premise — *returned == the row's non-null columns* —
is verified against a live request rather than assumed.

### 2.4 Audit parity is asked per block

`test/_helpers/audit-parity-ast.ts` walks the real TypeScript AST: for every
`.set({ … qualityStatus | lifecycleStatus | quarantined … })`, the nearest
enclosing block must also contain a `recordSystemClaimMutation` call. A sibling
branch that audits no longer excuses a silent one.

Both guards stay. The crude scan catches a mutation written in a shape nobody
anticipated; this one catches the branch. It uses the TypeScript compiler already
in `devDependencies` rather than adding ts-morph, and it lives in `test/` because
nothing shipped should import a compiler.

It found one unaudited block — `dedup-review.ts#resolve`, the authored
supersession path already exempted file-wide — and, in passing, two epistemic
writes in `reconcile.ts` that a line-oriented scan had never seen because the
`.set({ … })` spans several lines.

## 3. What these guards do NOT prove

- **That the SDK's pin is correct**, only that it is not stale. A pin naming the
  right tag against a spec that was captured wrongly is out of scope.
- **That pg-mem and Postgres agree.** The binding-order rule removes one trap;
  the real-Postgres suites remain the only evidence about semantics.
- **That a declared field is populated.** The contract now admits the field; it
  does not promise a value.
- **That an audited mutation is audited CORRECTLY** — only that the block records
  something.

## 4. Consequences

- Additive minor (9.9.0). Ten properties added to published read schemas; no
  property removed, no behaviour changed.
- Consumers regenerated from this spec will start receiving fields they were
  previously dropping. That is the point, and it is additive: a non-strict schema
  that gains a property keeps accepting every payload it accepted before.
- The SDK must re-pin to see them (`--source-ref=v9.9.0`); until it does, its
  tripwire reports the lag rather than staying quiet about it.
- Four new `test/architecture/` guards, all in the default suite, no database.

## 5. A precondition, recorded rather than assumed

The remote half of §2.1 is **machinery in place, not yet load-bearing**: this
repository's release tags exist locally and have never been pushed, so
`git ls-remote --tags` returns nothing and the tripwire reads "no releases
published" — which it correctly treats as `fresh`, because there is genuinely
nothing to lag behind.

It becomes a real comparison the moment the first release is published
(`git push --tags`, or a tag push that triggers `release.yml`). Until then the
guard is honest and vacuous, and this paragraph exists so that state is a
recorded decision rather than a silent one.
