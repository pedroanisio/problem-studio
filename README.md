---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code; restructured by Claude Opus 5.5 via Claude Code"
  date: "2026-12-09"
---

# Problem Studio — FRAME backend

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](./DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

## What this is

FRAME is a research ledger in which every claim, piece of evidence and verdict is
a first-class record, and a claim earns a proved status only through admissible
evidence. Anything a person would be tempted to type by hand — a frontier, a
confidence, a lifecycle label, an agent's track record — is **derived** from the
records beneath it. Language-model output enters only as a pending candidate and
becomes authoritative only by explicit acceptance (PALS's Law).

This repository is the **backend**: the data model, the deduplication and
reasoning engine, the RDF/SPARQL layer, governance, and the HTTP API. It is not
the frontend. Why it exists is in [PURPOSE.md](./PURPOSE.md); what it must become
is in [FRAME-VISION.md](./FRAME-VISION.md).

## Start here

| If you want | Read |
|---|---|
| Why this project exists | [PURPOSE.md](./PURPOSE.md) |
| What the system must become — **governing**, not aspirational | [FRAME-VISION.md](./FRAME-VISION.md) |
| Operating rules for AI coding agents | [CLAUDE.md](./CLAUDE.md) |
| Every guide, spec, ADR and plan | [docs/README.md](./docs/README.md) |
| Contributing: setup, gates, conventions | [CONTRIBUTING.md](./CONTRIBUTING.md) |
| Reporting a vulnerability; deployment defaults | [SECURITY.md](./SECURITY.md) |
| What changed, and why | [CHANGELOG.md](./CHANGELOG.md) |
| Epistemic commitments binding all of the above | [DISCLAIMER.md](./DISCLAIMER.md) |

Read [FRAME-VISION.md](./FRAME-VISION.md) before changing any derivation, read
model, or write gate — it decides the questions the rest defer to.

## Quick start

```bash
make env                      # creates .env with freshly generated secrets
docker compose up -d --build
curl -s http://localhost:8086/healthz   # -> {"ok":true}
```

That starts the API (host port `8086`), Postgres and Fuseki, with migrations
applied on boot. Every port binds to `127.0.0.1`; nothing is reachable from
another machine until you expose it deliberately. The server refuses to boot
with a signing secret or PII key this repository has published, and, in
production, with a short or malformed one; see [SECURITY.md](./SECURITY.md).

For a host-run dev server on `:8080`, the test and CI gates, and the task
runner, see the [development guide](./docs/guides/development.md).

API documentation is served by the running server: `GET /openapi.json`,
`GET /docs` (Swagger UI), `GET /redoc`.

## Using the API

*Branch on `code`, dispatch on `remediation.action`, retry iff `retryable` —
never parse `detail`.* Every refused write names the FRAME law it violated and,
where no field edit can satisfy that law, the epistemic move that will
(`add_evidence`, `record_verification`, `dispose_claim`, …).

| Topic | Guide |
|---|---|
| Routes, the agent contract, CRUD resources, profiles, auth, events | [HTTP API reference](./docs/reference/http-api.md) |
| Concurrent writers: `If-Match`, the acting session, review queues, leases, the feed | [Many agents, one ledger](./docs/guides/multi-agent.md) |
| Audit trail, `writePath`, reconciliation, `/system/state`, database backstops | [Ledger integrity](./docs/guides/ledger-integrity.md) |
| Running a problem-solving session as an AI agent | [frame-problem-solving skill](./.claude/skills/frame-problem-solving/SKILL.md) |
| Every claim state and transition | [FRAME state diagram](./docs/reference/frame-state-machine.md) |

The skill names only identifiers the server actually emits —
`test/architecture/skill-frame-drift.test.ts` fails the build if it names a law,
rule, action, error class, route or enum value the code does not.

An MCP server for this API ships from the frame-sdk monorepo
(`@problem-studio/mcp`); this repository hosts none. The backend is itself an MCP
*client* of doc-ray for citation resolution
([ADR-0005](./docs/adr/0005-resolvable-evidence.md)).

## Stack

- Node.js 22, TypeScript, Fastify 5, Zod
- Drizzle ORM + PostgreSQL 16 (row-level security per tenant); Apache Jena Fuseki for RDF
- problem+json error envelope (RFC 9457); Prometheus metrics
- DB-backed outbox with an HMAC-signed webhook relay
- Vitest (pg-mem by default, real Postgres for the proof suites), Biome, Docker Compose

## Code layout

| Path | Purpose |
|------|---------|
| `src/domain/` | Pure domain rules: FRAME core derivations, laws registry, conformance, dedup, sweep, metrics |
| `src/application/` | Orchestration and routes: the uniform CRUD layer (`crud/`), FRAME routes (`frame/`), RDF, reasoning, tenancy, auth, audit, papers/import |
| `src/infrastructure/` | Adapters: triple store, OWL reasoner, canonical extractor, source resolver, MCP client |
| `src/generated/` | Fastify bootstrap (`buildApp.ts`, `server.ts`), middleware chain, OpenAPI document, the **canonical** Drizzle schema (`db/schema.ts`), outbox and webhooks. The path name is historical; the code is operator-owned ([ADR-0002](./docs/adr/0002-operator-owned-codebase.md)) |
| `src/external-services/` | Standalone extractor/reasoner services, never mounted in the main app |
| `drizzle/` | Migrations generated from `src/generated/db/schema.ts` |
| `static/refs/` | Vendored upstream specifications (frozen) and the generated FRAME ontology |
| `scripts/` | Guards, generators and the Python problem-authoring CLIs ([scripts/README.md](./scripts/README.md)) |
| `test/` | Unit, route, architecture-guard and real-Postgres suites |

## License

[MIT](./LICENSE), © 2026 Pedro Anisio Silva.

The MIT license does not cover the external specifications reproduced
verbatim under `static/refs/`
([why they are there](./static/refs/human-readable/README.md)); they keep
their sources' terms. A file that states its own license keeps it:
[`static/refs/schemas/idea-lineage-v2.ttl`](./static/refs/schemas/idea-lineage-v2.ttl)
is [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/).
