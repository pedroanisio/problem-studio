---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5.5 via Claude Code — moved from README.md (Claude Opus 4.8 and later sessions)"
  date: "2026-12-09"
---

# Development guide

This work is subject to the methodological caveats and commitments described in
[@DISCLAIMER.md](../../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable
> reference should be taken for granted.

↑ [Documentation index](../README.md) · [Root README](../../README.md) ·
Process and standards: [CLAUDE.md](../../CLAUDE.md)

## Running it

**Local development** — the API runs on the host, Postgres in Docker:

```bash
make env                      # creates .env with freshly generated secrets
docker compose up -d db
npm install
npm run db:generate && npm run db:migrate
npm run dev
```

The dev server listens on **`:8080`** (`PORT`, [server.ts](../../src/generated/server.ts)).

**Full stack in Docker** — API + Postgres + Fuseki, migrations applied on boot:

```bash
make env
docker compose up -d --build
curl -s http://localhost:8086/healthz   # -> {"ok":true}
```

Compose publishes the API on host port **`8086`** (container `8080`), Fuseki on
`3030`, and Postgres on `5432`, **all bound to `127.0.0.1`** — see
[docker-compose.yml](../../docker-compose.yml). To reach the stack from another
machine, use the tunnel overlay (`make tunnel-up`, which runs the exposure
preflight first) or a `docker-compose.override.yml`; never edit the bindings
in place.

**Secrets.** `docker-compose.yml` has no fallback for `AUTH_ACCESS_TOKEN_SECRET`
or `PII_ENCRYPTION_KEY_BASE64`: a committed default is public, and the signing
secret mints `ops_admin` bearers. `make env` generates both into `.env` (it
never overwrites a value you set, and never prints one). The server refuses to
boot when either is a value this repository has published, and — with
`NODE_ENV=production`, as in the image — when the signing secret is shorter
than 32 characters or the PII key does not decode to 32 bytes
([deployment-secrets.ts](../../src/application/auth/deployment-secrets.ts)).
To rotate the PII key, move the old value to
`PII_ENCRYPTION_PREVIOUS_KEYS_BASE64` (decrypt-only) and set a new current key.
The `problem_studio` service `depends_on` both `db` and `fuseki` being healthy,
so a bare `docker compose up` starts all three; there is no API-only variant.

> **Port note.** `:8080` is correct for `npm run dev`; `:8086` is correct for the
> composed stack. Every URL in these docs is one or the other — `npm run
> check:docs` checks documented ports against `docker-compose.yml`.

`npm start` is the production entrypoint and expects the compiled artifact at
`dist/generated/server.js`; run `npm run build` first. For iteration use
`npm run dev`.

Publishing the API through Cloudflare (`make tunnel-up`) is gated on
`scripts/check-tunnel-safety.mjs`; see
[ADR-0025](../adr/0025-cloudflare-tunnel-ingress.md).

The Python CLIs for authoring and seeding problems are documented in
[scripts/README.md](../../scripts/README.md).

## Schema and migrations

[src/generated/db/schema.ts](../../src/generated/db/schema.ts) is the canonical
`frame_core` schema; its FRAME convergence target is
[static/refs/schemas/frame-schema.ts](../../static/refs/schemas/frame-schema.ts).
The `src/generated` path name is historical — the whole tree is operator-owned
([ADR-0002](../adr/0002-operator-owned-codebase.md)).

Generate migrations from the schema with `npm run db:generate`; never hand-edit
a migration that has shipped. The `drizzle/0000_*` baseline is stale — reset
instructions are in [frame-core-reconciliation.md](../history/frame-core-reconciliation.md).
`npm run check:db-generate` fails if generation is not idempotent.

## Task runner

[Makefile](../../Makefile) wraps the `package.json` scripts and adds the
workspace-hygiene targets npm cannot express. `make help` lists every target.
`make verify` runs the CI gates locally in the same order as
[ci.yml](../../.github/workflows/ci.yml); `make check` runs only the guards.

| Gate | Command |
|---|---|
| Environment + wiring | `npm run check:env` (also `make doctor`) |
| Type-check | `npm run build` |
| Lint | `npm run lint` |
| Tests + 90% coverage floor | `npm run test:coverage` |
| Drizzle idempotency | `npm run check:db-generate` |
| No embedded LLM SDKs | `npm run check:nlp-architecture` |
| Real-Postgres proofs | `npm run test:postgres` |
| Doc links, ports, ADR index | `npm run check:docs` |
| Governing documents linked | `npm run check:doc-graph` |
| FRAME ontology/alignment drift | `npm run check:frame-owl`, `check:frame-{epcl,trail,bcp,recrt}-align` |

### Real-Postgres proofs

`npm run test:postgres` runs every `test/integration/*.postgres.test.ts` — RLS,
gate serialization, the adversarial bypass suite, database backstops and
write-path provenance. They need `REAL_POSTGRES_DATABASE_URL`; without it they
**skip**, and with `REQUIRE_REAL_POSTGRES=1` (as CI sets) a missing URL
**fails** instead ([ADR-0031](../adr/0031-guards-that-run.md)). Run them against
a *fresh* cluster before trusting a green result: each suite migrates its own
database, and only a fresh cluster exercises the cluster-global role that
migration `0022` creates.

### `make doctor`

`verify` proves the code is correct; `doctor` proves the checkout it runs in is
sound. Every assertion is derived from the files themselves rather than from a
hand-maintained list:

| Asserted | Failure it catches |
|---|---|
| Node major agrees across `engines`, `Dockerfile`, and CI | the image ships a runtime nothing tested |
| `package-lock.json` matches `package.json`, and is installed | `npm ci` resolves a tree no local test ran against |
| every `process.env.*` read in `src/` is declared in `.env.example` | an undocumented knob arriving as `undefined` in production |
| every `.env.example` key is referenced by code or infrastructure | a documented knob that configures nothing |
| credential keys are marked `# secret` and left empty; the real `.env` is ignored and untracked | a committed secret |
| `make verify` runs exactly the npm scripts `ci.yml` runs | a CI gate nobody can reproduce locally, or a local gate CI never blocks on |
| every npm script the Makefile calls exists; `make help` and `.PHONY` cover every target | a target that fails only on invocation |
| every README references [DISCLAIMER.md](../../DISCLAIMER.md) | the [CLAUDE.md](../../CLAUDE.md) mandate silently lapsing |

Optional tooling (`docker`, `python3`, `psql`) is reported but never fatal.

## Generated artifacts

| Artifact | Regenerate with | Checked by |
|---|---|---|
| `static/refs/schemas/frame.owl`, `frame-*-align.ttl` | `make gen-frame` | `make check-frame` |
| [docs/reference/frame-state-machine.*](../reference/frame-state-machine.md) | `python3 scripts/generate_state_diagram.py` | — |
| `docs/erd.svg` (gitignored) | `python3 scripts/generate_erd.py` (gitignored, local only) | — |
| `drift-risk-map.{md,svg}` (gitignored) | the drift-risk-map skill | — |

## Cleaning up

Cleanup is tiered by how an artifact is recovered, because "not core" does not
imply "disposable" — several gitignored paths exist only on disk:

| Target | Removes | Recovered by |
|---|---|---|
| `make clean` | `dist/`, `coverage/`, `__pycache__/`, `*.pyc`, `*.tsbuildinfo` | `make build`, `make test-coverage` |
| `make clean-reports` | `docs/erd.svg`, `drift-risk-map.*`, `doc-hygiene-report.md`, `quarantine-*` | re-running the generating tool |
| `make distclean` | the above plus `node_modules/`, `.venv*/` | `make install` |
| `make clean-dry` | nothing — previews the first two tiers | — |

**Never deleted by any target** (gitignored *and* unrecoverable): the real
`.env`, `backups/`, `.agent-tasks/`, `.claude/settings*.json`, and two working
scripts that are ignored yet have no copy in git — `doc-quarantine.sh` and
`scripts/generate_erd.py`.

Since "core" is defined as *git-tracked*, that classification mirrors
`.gitignore` by hand and would rot the first time a new artifact appears.
`make clean-audit` asserts the four lists still partition the ignored set and
exits non-zero on an unclassified path.
