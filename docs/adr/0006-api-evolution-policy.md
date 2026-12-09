---
title: "ADR-0006: API Evolution Policy — Versioned Hard Cutover for Pinned Consumers"
status: accepted
date: "2026-08-13"
deciders: ["FRAME maintainers"]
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

# ADR-0006: API Evolution Policy — Versioned Hard Cutover for Pinned Consumers

| | |
|---|---|
| **Status** | Accepted (2026-08-13) |
| **Scope** | Every breaking change to the HTTP API surface (paths, methods, message shapes, error contract) |
| **Related** | `CHANGELOG.md` (the per-version record this policy governs); [`BEST_PRACTICES_ALIGNMENT.md`](../audits/BEST_PRACTICES_ALIGNMENT.md) finding M3 |

## 1. Context

The API's routes carry no version identifier (`/studios`, not `/v1/studios`),
and release 3.0.0 replaced `Trial.execution.progressMetric` with
`progressMetrics` with no compatibility alias — a hard cutover. The
best-practices assessment (finding M3) flagged this as the one strategic
decision requiring an explicit, published choice: the API-evolution pattern
literature documents two legitimate positions — perpetual backward
compatibility with no explicit versioning, versus explicit version
identifiers with parallel-run lifecycles (Two in Production, Limited
Lifetime Guarantee) — and warns only against holding *neither* position
deliberately. What was missing was not a mechanism but a published policy.

The decisive fact about this API's consumer population: consumers do not
integrate against a live, drifting HTTP surface. They integrate through
pinned, tagged releases — the frame-sdk workflow syncs the spec via
`spec-sync --source-ref <tag>` and ships versioned SDK releases through a
changesets flow. An upgrade is therefore always a deliberate consumer
action against a named version, never an ambush through a shared mutable
endpoint.

## 2. Decision

The API evolves by **versioned hard cutover**:

1. **One version in production.** The deployment serves exactly one API
   version at a time. There are no parallel `/v1`–`/v2` surfaces, no
   version-selection header, and no deprecation window on the wire. Two in
   Production and Limited Lifetime Guarantee are explicitly **not** adopted
   at this stage.
2. **Whole-API semantic versioning.** The served OpenAPI `info.version`
   equals the `package.json` version. Any breaking change to the surface
   (removed/renamed path or field, narrowed type, changed error class)
   requires a **major** bump; additive changes require a minor bump.
3. **Every break is recorded.** Each breaking change is documented in
   `CHANGELOG.md` under the major version that ships it, naming the old
   shape, the new shape, and the migration that rewrites stored rows.
   Writers of a removed shape are rejected with the standard `ER:*`
   problem envelope (ADR-0001), never silently coerced.
4. **Consumers pin; upgrades are deliberate.** The supported integration
   path is a pinned tagged release (frame-sdk `spec-sync --source-ref`).
   Consumers upgrade by moving their pin and following the changelog
   entry for the majors they cross.

## 3. Revisit trigger

This policy is valid **only while every consumer integrates through a
pinned artifact**. It must be revisited — and the Version Identifier +
Two in Production + Limited Lifetime Guarantee pattern set adopted —
before the first external tenant integrates directly against the live
HTTP surface without a pinned SDK, because a hard cutover on a shared
mutable endpoint is exactly the consumer ambush the pattern literature
warns about. Adopting that pattern set is itself a breaking change
(paths gain a version prefix), so it must ride a major version.

## 4. Consequences

- Positive: no dual-maintenance burden of parallel versions; the surface
  in production is always exactly the one in the spec, the changelog, and
  the pinned SDKs; the parity guard (`test/openapi-parity.test.ts`) stays
  one-dimensional.
- Negative: a consumer who ignores the pin-and-upgrade contract and calls
  the live endpoint directly has no grace window across a major release.
  That contract violation is made visible by this ADR rather than
  silently tolerated.
- The policy is enforced as a documented contract, and its presence is
  regression-guarded by `test/architecture/evolution-policy.test.ts`.
