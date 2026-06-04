# Problem Studio Backend Specification

> Generated from a backend specification by **SpecForge** v1.1.0.
> Spec version: `1.0.0`. Domain: `problem_studio`.

## Stack

- Node.js 22, TypeScript, Fastify 4
- Zod request validation
- Drizzle ORM + PostgreSQL 16
- Profile-aware auth, RBAC, idempotency, and concurrency middleware
- Profile-aware outbox / event relay surface
- problem+json error envelope (RFC 9457)
- Vitest test suite, Dockerfile, docker-compose

## Quick start

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run db:generate && npm run db:migrate
npm run dev
```

The HTTP service starts on `:8080`. Health probes: `GET /healthz`, `GET /readyz`.

API documentation:

- `GET /openapi.json` — the raw OpenAPI 3.1 document.
- `GET /docs` — Swagger UI, served from `@fastify/swagger-ui` against the same document.
- `GET /redoc` — Redoc, with the standalone bundle served locally via `@fastify/static` (no CDN dependency).

For local iteration, use `npm run dev`. `npm start` is a production-mode entrypoint and expects the compiled artifact at `dist/generated/server.js`, so run `npm run build` first if you want to boot the built output locally.

## Profile matrix

| Feature | mvp | production | event_driven |
|---------|-----|------------|--------------|
| Auth middleware | no | yes | yes |
| RBAC enforcement | no | yes | yes |
| Idempotency middleware | yes | yes | yes |
| Optimistic concurrency (`If-Match` / ETag) | no | yes | yes |
| Rate limiting | no | yes | yes |
| Outbox implementation | stub (logger-only) | stub (logger-only) | db-backed |
| Kafka publisher | no | no | yes |
| Subscription consumer | no | no | no |

Production-profile note:
- Under `production`, `src/generated/outbox.ts` is still a logger-only stub and `src/generated/webhooks/worker.ts` is still a stub dispatcher. Durable outbox persistence plus webhook delivery are only materialized under `event_driven`.
- SSE subscribers can still receive in-process events published through `enqueueEvent(...)`; the limitation is durability and relay ownership, not the in-process publish path.

## Generated layout

| Path | Purpose |
|------|---------|
| `src/generated/buildApp.ts` | Fastify bootstrap with middleware chain |
| `src/generated/server.ts` | Thin entrypoint that builds and listens |
| `src/generated/openapi.ts` | OpenAPI 3.1 document derived from the spec |
| `src/generated/db/schema.ts` | Drizzle schema for every entity |
| `src/generated/handlers/commands/*` | One generated handler per command |
| `src/generated/handlers/queries/*` | One generated handler per query |
| `src/generated/middleware/*` | Auth, tenancy, idempotency, concurrency, observability |
| `src/generated/outbox.ts` | Logger-only stub under `mvp` / `production`, DB-backed outbox under `event_driven` |
| `src/application/sideEffects/*` | Hand-edited side-effect implementations called by generated handlers |
| `src/domain`, `src/application`, `src/infrastructure` | Reserved extension zones for human-owned code |

## Working with generated assets

- Treat `src/generated` as compiler-owned output. Re-run SpecForge to replace it; do not hand-edit files there as a maintenance strategy.
- Put durable custom code in the extension zones: domain rules in `src/domain`, application orchestration and side-effect implementations in `src/application`, and adapters/integration code in `src/infrastructure`.
- For `side_effect` commands, implement the emitted stub in `src/application/sideEffects/<CommandName>.ts`. Generated handlers await that hook before they emit the success event.
- When debugging runtime drift, inspect `src/generated/openapi.ts`, `src/generated/router.ts`, and `src/generated/db/schema.ts` first; those files describe the emitted HTTP surface, route wiring, and persistence model.
- For multi-region JWT specs, configure the suffixed verifier env vars from `.env.example` (`JWKS_URI__<SCHEME>`, `OAUTH_AUDIENCE__<SCHEME>`, `OIDC_ISSUER_URL__<SCHEME>`). Those are the runtime names the generated auth middleware actually reads.

## Operations

- **Commands:** 12 (12 public)
- **Queries:** 4
- **Events:** 5
- **Bindings:** 16

This project was machine-generated. Treat `src/generated` as compiler-owned and re-generatable. Put human-owned extensions in `src/domain`, `src/application`, and `src/infrastructure`.
