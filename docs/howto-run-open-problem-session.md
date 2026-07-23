---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
    Verify all steps against your own environment before relying on them.
  generated_by: "Claude Opus 4.8 (1M context) via Claude Code"
  date: "2026-07-22"
last_verified: 2026-07-22
tool_versions:
  - tool: "problem-studio"
    version: "branch feat/admin-control-plane (commit 37b2b05)"
  - tool: "KTree Studio (obsidian-zirconium-octagon-dagger)"
    version: "0.1.0-rc.4"
  - tool: "frame-research-lab problem_studio scripts"
    version: "ramsey/scripts/problem_studio (stdlib-only, Python >= 3.8)"
  - tool: "Node.js"
    version: "22.x"
  - tool: "Docker Engine + Compose v2"
    version: "host-installed"
---

# How to Run an Open Math Problem Through the Full KTree Toolchain

## Overview

This guide takes one open mathematics problem from zero to a persisted,
reportable epistemic record. You will: start the Problem Studio API, register
the problem as a canonical FRAME record, run a structured reasoning session in
KTree Studio, commit the session's claims into the Problem Studio record, and
render the record as a Markdown/PDF report.

**Audience:** researchers working in the `~/codebases/ktree-reasoning`
workspace who know what Problem Studio and KTree Studio are but have not wired
a session end-to-end.

**Non-goals:** production auth (JWKS), the `@problem-studio/*` TypeScript SDK
(`frame-admin`), SPARQL queries against the Fuseki mirror, and bulk corpus
seeding. See [Next Steps](#next-steps).

## Prerequisites

1. Docker Engine with Compose v2 — `docker compose version` succeeds.
2. Node.js 22 — `node --version` prints `v22.x`.
3. Python ≥ 3.8 — `python3 --version`. All Python tooling used here is
   stdlib-only; no `pip install` is required.
4. The three repos checked out as siblings:
   `ls ~/codebases/ktree-reasoning` lists `problem-studio`,
   `obsidian-zirconium-octagon-dagger`, and `frame-research-lab`.
5. An LLM provider key for the reasoning session: `ANTHROPIC_API_KEY` or
   `OPENAI_API_KEY` set in your shell (`printenv ANTHROPIC_API_KEY` is
   non-empty).
6. Host ports **8086** (API), **5432** (Postgres), **3030** (Fuseki), and
   **5173** (Vite) free — `ss -tlnp | grep -E ':(8086|5432|3030|5173)'`
   prints nothing.

## Steps

### Step 1: Start the Problem Studio stack

The API, its Postgres, and the Fuseki triple store run from this repo's
compose file. Migrations apply automatically on boot.

```bash
cd ~/codebases/ktree-reasoning/problem-studio
docker compose up -d --build
```

Verify:

```bash
curl -s http://localhost:8086/healthz
# → {"ok":true}
```

If the app container exits with `Error: Can't find meta/_journal.json`, the
image was built from a checkout with `umask 077` permissions and the runtime
user cannot read `/app/drizzle`. Confirm the two runtime `COPY` lines in
`Dockerfile` carry `--chown=node:node`, then rebuild with
`docker compose up -d --build`.

### Step 2: Export the shared credentials

Every CLI in this guide authenticates with the same HMAC secret the server
was started with, and — because Postgres row-level security scopes every read
and write to a tenant — every tool must act inside the **same tenant**. The
`frame-research-lab` client hardcodes the tenant `problem_studio-single-tenant`,
so that is the tenant this guide uses everywhere.

```bash
export AUTH_ACCESS_TOKEN_SECRET=local-dev-secret-change-me   # compose default
export PS_BASE_URL=http://localhost:8086
export PS_TENANT=problem_studio-single-tenant
```

Verify: `printenv AUTH_ACCESS_TOKEN_SECRET PS_BASE_URL PS_TENANT` prints all
three values.

If you overrode `AUTH_ACCESS_TOKEN_SECRET` in `docker-compose.yml` or a
`.env` file, export that value instead — a mismatch produces `401` on every
write in the following steps.

### Step 3: Register the open problem

`scripts/create_problem.py` posts one problem to `POST /problems` and lets the
server's Zod schema + frame_core domain laws validate it (PALS's Law: the
client does not re-implement verification). `--ensure-tenant` provisions the
tenant through the ops-admin `/admin/tenants` route first. `V:OPN` is the
FRAME verdict for an open problem.

```bash
cd ~/codebases/ktree-reasoning/problem-studio
python3 scripts/create_problem.py \
  --base-url "$PS_BASE_URL" \
  --tenant-id "$PS_TENANT" \
  --ensure-tenant \
  --title "Irrationality of zeta(5)" \
  --domain "analytic number theory" \
  --target "Decide whether zeta(5) is irrational" \
  --statement "Determine whether the value of the Riemann zeta function at s=5 is irrational." \
  --verdict V:OPN --verdict-confidence 0.0
```

Verify: the command prints the server-assigned row as JSON. Record its `id`:

```bash
export CANONICAL_PID=<uuid printed above>
```

Failure paths:

- `401 Unauthorized` — the exported secret does not match the running
  server's `AUTH_ACCESS_TOKEN_SECRET`. Re-check Step 2.
- `403` with an `ER:*` envelope mentioning tenant — the tenant is not
  provisioned or inactive; re-run with `--ensure-tenant`.
- `422` with an RFC 9457 body — the server rejected a field. The error names
  the exact field; fix the flag, do not patch the client.

### Step 4: Checkpoint — read the record back

Use the `frame-research-lab` client (a different codebase, different HTTP
stack) to confirm the record is visible across tools. It mints its own bearer
for `problem_studio-single-tenant` from the same secret.

```bash
cd ~/codebases/ktree-reasoning/frame-research-lab/ramsey
python3 scripts/problem_studio/problem_studio_client.py status --pid "$CANONICAL_PID"
```

Verify: the output shows the problem title, verdict `V:OPN`, and zero counts
for claims/facts/evidence.

If the problem is **not found** while Step 3 succeeded, the tenants differ —
this client cannot change its tenant, so the fix is always to redo Step 3
with `--tenant-id problem_studio-single-tenant`.

### Step 5: Prepare KTree Studio

KTree Studio is the session engine: it streams the model, structures the
output into a tagged reasoning tree
(`[Ground] → [Plan] → … → [FINAL ANSWER]`), and persists each run to
`.ktree-sessions/`. It needs its own Postgres database; reuse the Postgres
container Step 1 already started.

```bash
docker exec problem-studio-db-1 psql -U postgres -c "CREATE DATABASE ktree;" || true
cd ~/codebases/ktree-reasoning/obsidian-zirconium-octagon-dagger
cp -n .env.example .env
```

Edit `.env`: set your provider key (`ANTHROPIC_API_KEY=...`) and
`DATABASE_URL=postgresql://postgres:postgres@localhost:5432/ktree`.

Then install and start (the `predev` hook builds the runtime, contracts, and
plugins before Vite launches):

```bash
npm install
npm run dev
```

Verify: Vite prints a local URL (default `http://localhost:5173`); opening it
shows the KTree Studio UI.

If `npm run dev` fails inside `runtime:build` or `contracts:build`, run the
failing script directly (`npm run runtime:build`) and read its error — the
Vite config imports `dist/server/stream-proxy.mjs`, so the dev server cannot
start until the runtime build succeeds.

### Step 6: Run the reasoning session

In the KTree Studio UI, start a new session and paste the problem exactly as
registered in Step 3 — same statement, same target — so the trace and the
canonical record describe the same object. Let the run finish through
`[FINAL ANSWER]` (or its refine pass).

Verify: a new session pair exists on disk —

```bash
ls -t ~/codebases/ktree-reasoning/obsidian-zirconium-octagon-dagger/.ktree-sessions | head -2
# → <date>_<agent>_<model>_<hash>.json + .events.jsonl
```

If no file appears, the session did not complete; check the UI for a
validation error on the reasoning tree and the terminal running Vite for
server-side errors.

### Step 7: Commit the session into Problem Studio

`populate_studios.py` is the bridge: for each distinct problem found in the
session files it creates a Problem, a Studio, commits each session, and with
`--with-claims` posts each session's final answer as a Claim. It conforms
every request body to the live `openapi.json`, so it survives contract drift.
It authenticates with a pre-minted bearer (`KTREE_API_TOKEN`); mint one with
the client from Step 4 (same tenant, `researcher,admin` roles).

```bash
cd ~/codebases/ktree-reasoning/frame-research-lab/ramsey
export KTREE_API_TOKEN=$(python3 scripts/problem_studio/problem_studio_client.py token)
python3 scripts/problem_studio/populate_studios.py \
  --base-url "$PS_BASE_URL" \
  --sessions-dir ~/codebases/ktree-reasoning/obsidian-zirconium-octagon-dagger/.ktree-sessions \
  --with-claims \
  --limit 1
```

**Known seam:** `populate_studios.py` creates a *new* Problem row derived
from the session metadata — it does not attach to `$CANONICAL_PID`. After
this step the record set contains the canonical row (rich FRAME fields,
Step 3) and the import-derived row (studios, sessions, claims). The claims
live under the imported row; capture its id from the script output:

```bash
export IMPORTED_PID=<problem id printed by populate_studios.py>
```

Verify: the script output shows `POST /problems`, `POST /studios`, session
commits, and claim posts, each with a 2xx status.

Failure paths:

- Aborts after preflight with a 401 note — `KTREE_API_TOKEN` is empty or
  minted against the wrong secret; re-export it in the same shell where
  `AUTH_ACCESS_TOKEN_SECRET` is set.
- A per-item line reporting an unmapped required field — the live API now
  requires a field the session data lacks. The script names the field; this
  is a contract change to fix in the script's field map, not by hand-editing
  session files.

### Step 8: Inspect the full record

```bash
cd ~/codebases/ktree-reasoning/frame-research-lab/ramsey
python3 scripts/problem_studio/problem_studio_client.py status --pid "$IMPORTED_PID"
python3 scripts/problem_studio/problem_studio_client.py dump --pid "$IMPORTED_PID" --out record.json
```

Verify: `status` shows a non-zero claim count; `record.json` exists and
contains the problem plus every scoped and flat resource
(`claims`, `facts`, `frontier`, `generativeness`, `trials`, …).

### Step 9: Generate the report

Render the record to shareable documents (stdlib-only renderer; formats:
`json`, `md`, `docx`, `pdf`, `all`).

```bash
cd ~/codebases/ktree-reasoning/frame-research-lab/ramsey
python3 scripts/problem_studio/generate_problem_report.py \
  --pid "$IMPORTED_PID" --format all --out zeta5-report
```

Verify: `ls zeta5-report.*` lists `.json`, `.md`, `.docx`, and `.pdf` files,
and the Markdown opens with your problem's title and claims.

If you omit `--pid`, the script auto-picks the `book-ramsey` problem — always
pass `--pid` for a new problem.

## Verification

End-to-end check — one command per layer:

```bash
curl -s http://localhost:8086/healthz                                    # API up
python3 ~/codebases/ktree-reasoning/frame-research-lab/ramsey/scripts/problem_studio/problem_studio_client.py get problems | grep -c "zeta(5)"   # ≥ 2: both problem rows exist
ls ~/codebases/ktree-reasoning/frame-research-lab/ramsey/zeta5-report.pdf  # report rendered
```

All three succeed → the pipeline is complete: API record → session trace →
committed claims → report.

## Troubleshooting

- **Every read returns empty / problem not found, but writes succeeded** —
  tenant mismatch under row-level security. All tools in this guide must use
  `problem_studio-single-tenant` (the `frame-research-lab` client cannot use
  any other).
- **`401` from any script** — `AUTH_ACCESS_TOKEN_SECRET` in your shell
  differs from the one the server container was started with. `docker exec
  problem-studio-problem_studio-1 printenv AUTH_ACCESS_TOKEN_SECRET` shows
  the server's value.
- **Connection refused** — check which port the tool is aimed at. The
  in-repo tools (`scripts/create_problem.py`, `scripts/seed_problems.py`,
  `scripts/load_unified_fixture.py`, `scripts/seed-hadamard-668.mjs`) default
  to the composed stack on **8086**; pass `--base-url http://localhost:8080`
  when you are running the API with `npm run dev` instead. The
  `frame-research-lab` tools live in another repo and still default to
  **8080**, so always pass `--base-url "$PS_BASE_URL"` to those.
- **App container waits forever on startup** — `depends_on` requires the
  `db` and `fuseki` healthchecks; `docker compose ps` shows which dependency
  is unhealthy, `docker compose logs fuseki` usually explains it.
- **Two problem rows for one problem** — expected with the current tooling
  (see Step 7's seam). Report against `$IMPORTED_PID`; treat
  `$CANONICAL_PID` as the hand-authored FRAME record until an
  attach-to-existing-problem path exists in `populate_studios.py`.

## Next Steps

- Seed a whole curated corpus instead of one problem:
  `problem-studio/scripts/seed_problems.py` (idempotent batch driver over
  the same primitives as `create_problem.py`).
- A worked exemplar of a fully seeded epistemic record (Hadamard order 668):
  `frame-research-lab/ramsey/scripts/problem_studio/seed_problem_studio.py`.
- Push derived computation results into an existing record:
  `frame-research-lab/ramsey/scripts/problem_studio/write_salvage_to_record.py`.
- Query the RDF mirror: with `FUSEKI_URL` set (compose default), each
  problem's RDF is mirrored to a named graph — Fuseki UI at
  `http://localhost:3030`.
- Machine-readable FRAME vocabulary: `GET http://localhost:8086/frame/vocabulary`;
  interactive API reference at `/docs` and `/redoc`.
- Build a UI on the typed client: the `@problem-studio/*` SDK monorepo at
  `~/codebases/ktree-reasoning/frame-admin` (transport, Zod schemas, React
  hooks).
