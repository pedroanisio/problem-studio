---
title: "ADR-0034: Shapes, Numbers and Surfaces (v9.11.0)"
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

# ADR-0034: Shapes, Numbers and Surfaces (v9.11.0)

| | |
|---|---|
| **Status** | Accepted — additive contract change plus one correction |
| **Date** | 2026-08-15 |
| **Scope** | `src/generated/openapi.ts` (12 response declarations), `src/application/frame/vocabulary.ts`, `system-state.ts`, `src/domain/law-parity.ts`, `scripts/check-doc-drift.mjs`; two new `test/architecture/` guards; cross-repo: `frame-sdk` api-extractor coverage for three packages |
| **Reported by** | `drift-risk-map.md` — couplings #8, #9, #10, #11, #12, all MODERATE |
| **Builds on** | [ADR-0032](./0032-contracts-that-cannot-drift-quietly.md) (the CRUD half of the same shape problem), [ADR-0031](./0031-guards-that-run.md), [ADR-0024](./0024-law-registry-and-enforcement-telemetry.md), [ADR-0018](./0018-self-service-identity.md) |

## 1. Five couplings, one habit

The CRITICAL findings were guards that did not run (ADR-0031). The HIGH ones
were guards that checked less than their name said (ADR-0032). These five are
quieter still: **guards that check the right thing about the wrong half of the
subject.**

Each is a real, wired, passing check whose scope was set by hand and then stayed
where it was put while the thing it guards grew past it.

### D1 — Parity compared paths, and shapes drifted behind it (#8, #9)

`openapi-parity.test.ts` proves every registered route is in the served document
and vice versa, bidirectionally, with a self-check. It compares **paths and
methods**. Twenty-five modules hand-write an OpenAPI entry beside a
hand-written handler, and nothing compared the two descriptions of the response.

Twelve operations had drifted:

- **six declared a 200 with no schema at all** — the whole `/admin/*` fleet
  surface, so every generated client typed it `unknown`;
- **two list envelopes declared `next_cursor`, and marked it REQUIRED**, while
  every handler returns `nextCursor`. A strict consumer rejected every page; a
  lenient one silently lost pagination. `/problems/{problemId}/sources` declared
  it correctly, which is what a hand-mirror looks like from the inside;
- **four returned fields nobody had declared**, including the two numbers on
  `/frame/laws` that say how thin the law coverage actually is
  (`fullBackstops`, `unbacked`) — the honest half of a report whose whole
  purpose is not overstating coverage, dropped by every schema-faithful consumer.

### D2 — The API-surface gate was asked about half the surface (#10)

`docs:api:check` runs api-extractor and fails when a package's public API
differs from its checked-in report. It is wired into CI. It named **three**
packages by hand while the workspace publishes **six**: `sdk-types`,
`sdk-schemas` and `mcp` shipped with no report at all — 30,000+ lines of public
surface, the entire generated type set among them, free to change with nothing
to say so. Green because it ran, not because it had been asked.

### D3 — An ADR number is an identity, and identity was unchecked (#11)

`checkAdrIndex` asserted that every ADR file has a link row in the docs index.
Indexed-ness is not identity. Nothing checked that two files do not claim the
same number, that a file's `title:` agrees with its filename, or that a citation
resolves at all.

This is not hypothetical: during this work two concurrent sessions each wrote an
"ADR-0031" — one about CI guards, one about execution provenance. Every existing
citation of ADR-0031 would have named two different decisions, and the doc guard
would have passed.

### D4 — An exemption that could never fire (#12)

`AUDIT_EXEMPT_MUTATORS` maps file paths to reasons, mirrored by hand against the
filesystem. The reverse check asked whether each exempted file still *mentions*
an epistemic column. That is a weaker question than the one an exemption makes,
and `src/application/crud/factory.ts` passed it while being **inert**: the rule
skips any file that mentions `recordSystemClaimMutation`, and factory.ts calls
it — so the file was never a candidate for the violation its exemption claimed
to license.

## 2. Decisions

### 2.1 Responses are validated against the contract, not compared to it

There is no second declaration to compare against — Fastify is given no response
schema here, so the handler's return statement IS the shape. So
`test/architecture/response-shape-parity.test.ts` issues the requests and holds
the answers against the published document: 27 non-CRUD reads, each checked for
undeclared properties, missing required properties, and a declared media type
that matches what was served.

Its JSON Schema reading is deliberately permissive where the document is:
an object with neither `properties` nor `additionalProperties` declares nothing
and therefore forbids nothing, and `additionalProperties: <schema>` is how the
vocabulary's enum table and the dossier's collections are written. Getting
either wrong produces false positives, and a guard with false positives collects
exemptions until it means nothing.

Reachability is itself asserted. A probe-based rule fails open when the probes
stop landing, so an operation that stops answering 200 fails the guard rather
than quietly leaving it.

The five structural invariants parity never asserted — unique `operationId`,
present `operationId`, and path parameters declared exactly where they are used
— are now checked too. All were already clean; they are pinned because each one
is a silent break in a **generated client** rather than in this service.

### 2.2 Every published package's surface is pinned

`sdk-types`, `sdk-schemas` and `mcp` gained an `api-extractor.json` and a
checked-in report, and `docs:api:check` filters all six packages.
`tools/pipeline-check/surface-coverage.test.ts` asserts the filter list against
the workspace in both directions, because the list is a hand-written mirror of
"packages that have api-extractor configured" and a new package would otherwise
join the unguarded half in silence.

It also asserts a report EXISTS and is not a stub: api-extractor *creates* a
missing report and warns rather than failing, so absence reads exactly like
agreement.

### 2.3 An ADR number is checked as an identity

`checkAdrIndex` now also rejects two files claiming one number and a citation
naming a number no file carries — scanning `src/**/*.ts` as well as the docs,
because that is where ADRs are cited most often. `checkAdrTitles` requires the
`title:` frontmatter to name the number in its own filename: a link resolves the
filename, and a reader believes the title.

### 2.4 An exemption must be able to fire

The reverse-direction check now removes the exemption and requires the rule to
bite. "Would this file be reported without this entry?" is the question an
exemption actually answers.

`src/application/crud/factory.ts` was removed from `AUDIT_EXEMPT_MUTATORS` under
that rule. Its reasoning is true and worth keeping, so it stays as prose in the
list's own note — the branches it describes are covered by `AUDIT_EXEMPT_BLOCKS`,
whose rule does not skip whole files. Both removals this list has seen came from
a reverse-direction check.

## 3. What these guards do NOT prove

- **That a declared schema is the RIGHT shape** — only that it describes what
  the service actually sent, for the requests this suite can make.
- **That an unreachable operation is correct.** Five are declared unreachable
  with reasons; they are unguarded by this rule and say so.
- **That an API report is a GOOD surface** — only that a change to it is
  visible.
- **That an ADR's content matches its number** — only that the number is unique,
  self-consistent and resolvable.

## 4. Consequences

- Additive minor (9.11.0). Twelve response declarations gained schemas or
  fields. One correction: the `ListClaimsForProblem` and `ListStudiosForProblem`
  envelopes declared `next_cursor` (required) and now declare `nextCursor`
  (optional), matching what the handlers have always returned. No consumer could
  have been reading `next_cursor` successfully, because it was never sent.
- The SDK's `surface` gate now covers six packages instead of three; the first
  run wrote three new reports totalling ~31,000 lines of previously unpinned
  public API.
- `check:docs` reads `src/**/*.ts` for ADR citations, so a dangling `ADR-NNNN`
  in a code comment now fails the doc gate.
