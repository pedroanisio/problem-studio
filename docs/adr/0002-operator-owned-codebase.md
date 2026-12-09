---
title: "ADR-0002: Operator-Owned Codebase and Historical src/generated Namespace"
status: accepted
date: "2026-06-05"
deciders: ["FRAME maintainers", "operator"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 (1M context) via Claude Code"
  date: "2026-07-23"
---

# ADR-0002: Operator-Owned Codebase and Historical `src/generated` Namespace

| | |
|---|---|
| **Status** | Accepted |
| **Date** | 2026-06-05 |
| **Deciders** | FRAME maintainers, operator |
| **Related** | [`docs/adr/0001-agent-actionable-error-envelope.md`](./0001-agent-actionable-error-envelope.md), [`README.md`](../../README.md), [`docs/history/frame-core-reconciliation.md`](../history/frame-core-reconciliation.md), [`docs/history/frame-gap-closure-plan.md`](../history/frame-gap-closure-plan.md), [`docs/architecture/referential-integrity-architecture.md`](../architecture/referential-integrity-architecture.md) |
| **Scope** | Repository ownership, schema authority, documentation wording, and future automation boundaries |

## 1. Context

The repository contains source paths under `src/generated/`. Earlier documents
used that path name as if it implied an active automation ownership boundary.
That is no longer true and is now a source of confusion.

The current maintained state is:

- The whole codebase is maintained by the operator.
- `src/generated/db/schema.ts` is the canonical, hand-reconciled Drizzle schema
  for the live `frame_core` implementation.
- The FRAME convergence target remains `static/refs/schemas/frame-schema.ts`, but the
  runtime schema authority is the committed TypeScript schema.
- Migrations under `drizzle/` are derived from the canonical schema, not the
  other way around.
- The `src/generated` directory name is historical. It is a namespace retained
  for continuity, not an ownership or overwrite contract.

Keeping stale automation-ownership language creates an operational hazard:
contributors may avoid editing the canonical schema, expect absent tooling to
restore files, or treat reviewed operator work as disposable generated output.

## 2. Decision

The repository is **fully operator-owned**.

`src/generated` is a historical path name only. It does not mark a generator,
SpecForge, automation, or tooling ownership boundary. Files under that namespace
must be treated as first-class maintained source files unless a future accepted
ADR explicitly creates a narrower automated contract.

`src/generated/db/schema.ts` is the source of truth for the operational
`frame_core` database model. Any schema-changing work must edit, review, and
validate that file as maintained source. Generated or derived artifacts may be
created from it, but they must not silently replace it.

Future automation may assist the operator, but it has no independent authority.
Any such tooling must either:

- read from the canonical source of truth and emit derived artifacts, or
- produce reviewable patches that the operator accepts through the normal code
  review path.

Automation must not be documented as owning the codebase, owning
`src/generated/db/schema.ts`, or having permission to overwrite FRAME tables.

## 3. Documentation Rule

Repository documentation must use ownership language consistently:

- Say **operator-owned**, **operator-maintained**, **canonical schema**, or
  **historical namespace**.
- Do not describe the current codebase, schema, or `src/generated` namespace as
  owned by a generator, owned by SpecForge, a generated-only zone, or subject to
  unreviewed regeneration.
- If a future generator is introduced, document it as a tool with a bounded
  input/output contract, not as the owner of committed source.
- When explaining `src/generated`, state that the path name is historical if
  there is any risk of confusing it with an active generator boundary.

This rule applies to README files, ADRs, design notes, implementation plans,
architecture risk tables, and inline documentation.

## 4. Consequences

Accepted consequences:

- Contributors can edit `src/generated/*` files when those files are the correct
  maintained surface for the change.
- Schema changes must flow through `src/generated/db/schema.ts` first, then into
  derived migration or contract artifacts.
- Reviews should reject wording that reintroduces generator ownership as a fact
  about the current repository.
- If automation is reintroduced, it needs a separate ADR that defines its exact
  authority, inputs, outputs, failure modes, and review gate.

Rejected interpretation:

- The `src/generated` name does not mean "do not edit".
- The `src/generated` name does not mean "safe to overwrite".
- Prior generator-related caveats are historical notes only and are not active
  maintenance instructions.

## 5. Verification

The current documentation has been aligned with this ADR by removing stale
generator-ownership language from:

- [`README.md`](../../README.md)
- [`docs/history/frame-core-reconciliation.md`](../history/frame-core-reconciliation.md)
- [`docs/history/frame-gap-closure-plan.md`](../history/frame-gap-closure-plan.md)
- [`docs/architecture/referential-integrity-architecture.md`](../architecture/referential-integrity-architecture.md)

The expected validation is:

```bash
npm run check:docs
git diff --check
```

A repository-wide ownership phrase search for obsolete automation-ownership
wording should return no matches.
