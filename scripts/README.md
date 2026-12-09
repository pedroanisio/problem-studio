---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-08"
---

# Problem Studio CLI — `create_problem.py` & `seed_problems.py`

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

Two stdlib-only Python tools for writing FRAME problems into a running Problem
Studio API over its uniform `frame_core` CRUD surface
([`src/application/crud`](../src/application/crud)):

| Tool | Purpose |
|------|---------|
| [`create_problem.py`](./create_problem.py) | Create **one** problem from CLI flags or a JSON body. |
| [`seed_problems.py`](./seed_problems.py) | Create a **diverse corpus** from [`seeds/problems.json`](./seeds/problems.json), idempotently. |

`seed_problems.py` imports its auth and transport primitives directly from
`create_problem.py`, so token minting, tenant provisioning, and error rendering
have a single source of truth.

> ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
> error. Absence of output verification is a design defect, not a runtime bug.
> Both tools treat their input as untrusted and rely on the server's Zod request
> schema and `frame_core` domain laws as the verification layer — they do **not**
> re-implement validation client-side, and they surface every server rejection
> (the RFC 9457 / `ER:*` envelope) verbatim. See [ADR-0001](../docs/adr/0001-agent-actionable-error-envelope.md).

---

## Prerequisites

- Python 3.9+ (standard library only — no `pip install`).
- A running API — see [Which port?](#which-port) below.
- A credential — see [Authentication](#authentication).

### Which port?

The two deployments listen on **different host ports**. Getting this wrong is the
single most common "connection refused":

| How you started it | Host URL | Why |
|---|---|---|
| `docker compose up` | `http://localhost:8086` | [`docker-compose.yml`](../docker-compose.yml) publishes `"127.0.0.1:8086:8080"` — host `8086` (loopback only) → container `8080`. |
| `npm run dev` | `http://localhost:8080` | [`src/generated/server.ts`](../src/generated/server.ts) binds `process.env.PORT || 8080` directly on the host. |

**Both CLIs default to the Docker URL** (`DEFAULT_BASE_URL = "http://localhost:8086"`).
When you run against `npm run dev`, pass `--base-url http://localhost:8080` or export
`API_BASE_URL=http://localhost:8080`. Every Docker-context example below therefore
omits `--base-url`; every dev-server example states it explicitly.

Confirm the server is up:

```bash
# Docker stack (docker compose up)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8086/healthz   # -> 200

# local dev server (npm run dev)
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/healthz   # -> 200
```

> This mapping is enforced by [`test/scripts/python-cli-contract.test.ts`](../test/scripts/python-cli-contract.test.ts),
> which reads the published port straight out of `docker-compose.yml` and fails if
> either CLI default or this document drifts from it.

---

## Authentication

Every CRUD write runs the full middleware chain — **authenticate → rate-limit →
attach-tenant → idempotency → validate → RBAC → persist** — regardless of
deployment profile ([`src/application/crud/factory.ts`](../src/application/crud/factory.ts)).
Two credential modes are supported.

### 1. Local HMAC bearer (default)

A token of the form `local.<base64url(payload)>.<hex hmac-sha256>` is minted
locally, signed with the **same `AUTH_ACCESS_TOKEN_SECRET` the server was started
with** ([`src/generated/middleware/auth.ts`](../src/generated/middleware/auth.ts)).
The payload carries `sub`, `tenant_id`, and `roles` (default `researcher`, which
RBAC requires for `CreateProblem`).

```bash
# server and client must share the secret
AUTH_ACCESS_TOKEN_SECRET=dev-secret npm run dev          # server, on :8080
AUTH_ACCESS_TOKEN_SECRET=dev-secret python scripts/create_problem.py \
    --base-url http://localhost:8080 ...                 # client — dev server needs the flag
```

If the API runs in the bundled container, read the secret it actually booted with
(and drop `--base-url` — `:8086` is the default):

```bash
SECRET=$(docker exec problem-studio-problem_studio-1 printenv AUTH_ACCESS_TOKEN_SECRET)
AUTH_ACCESS_TOKEN_SECRET="$SECRET" python scripts/create_problem.py ...
```

### 2. API key

Pass `--api-key <key>` (sent as `x-api-key`). The key must already exist in the
`api_keys` table — the server stores only its SHA-256 hash. A valid key skips the
tenant-membership check and defaults the role to `researcher`.

### Tenant rules (read this before your first write)

`attachTenant` reads `tenant_id` from the credential, and `withRequestTenant`
([`src/generated/middleware/tenant.ts`](../src/generated/middleware/tenant.ts))
then enforces:

1. **The tenant must exist and be `active`.** Use `--ensure-tenant` to provision
   it first via the ops-admin `/admin/tenants` route. Provisioning records the
   `--sub` value as the tenant **owner**.
2. **Bearer subjects need a membership.** A `researcher` bearer can only act if
   its `sub` matches a membership in that tenant — the owner created in step 1
   qualifies. **A bearer whose `sub` differs from the owner (and has no
   membership) is rejected with `403`**, even for reads. Keep `--sub` consistent
   across create, seed, and any follow-up list/read calls. (API keys are exempt
   from the membership check.)

---

## Hand-authoring a problem

A human authors a problem the same way they'd author config: **scaffold → edit →
submit**. No hand-written JSON from scratch, no memorizing the field list.

```bash
# 1. see what starting points exist
python scripts/create_problem.py --list-templates

# 2. emit an editable skeleton (blank, or a shape-specific template)
python scripts/create_problem.py --scaffold --template conjecture -o my-problem.json

# 3. edit my-problem.json in your editor — fill title/domain/target and anything else

# 4. submit it
AUTH_ACCESS_TOKEN_SECRET="$SECRET" python scripts/create_problem.py \
    --from-json @my-problem.json --ensure-tenant
```

The scaffold is plain JSON with an inline `_help` block describing every field
and its constraints. **Documentation keys (`_template`, `_about`, `_help`, any
`_`-prefixed key) and blank values (`null`, `""`, `{}`, `[]`) are stripped on
submit** — so you can leave a field empty to omit it, and an unfilled *required*
field surfaces as a clear `missing required field(s)` message instead of an
opaque server `422`. `--from-json` and `seed_problems.py` share this exact
normalization (`clean_body`), so a scaffold and a seed row are treated identically.

### Templates (`scripts/templates/*.json`)

| Template | Use it for |
|----------|------------|
| `blank` | Every field present with inline `_help`; the general starting point. |
| `conjecture` | A named conjecture / open question. |
| `decision-problem` | A yes/no decision (membership, equality of classes, separation). |
| `optimization` | A best-ratio / tight-constant / exact-value bound problem. |

Add your own by dropping a `<name>.json` into `scripts/templates/`; give it an
`_about` blurb and it shows up in `--list-templates` automatically. To author a
genuinely empty problem, scaffold `blank` and fill only the three required
fields.

> Templates are starting points, not validated submissions. Placeholder text
> like `<conjecture>` satisfies the non-empty check but says nothing — the author
> is responsible for replacing it. Per PALS's Law, the server's domain laws remain
> the verification layer; the scaffold only lowers the cost of getting the shape right.

---

## `create_problem.py` — single problem

### Fields

From the `Problem` entity ([`src/application/crud/entities.ts`](../src/application/crud/entities.ts)):

| Field | Flag | Notes |
|-------|------|-------|
| `title` | `--title` | **required**, 1–300 chars |
| `domain` | `--domain` | **required**, 1–300 chars |
| `target` | `--target` | **required** |
| `statement` | `--statement` | optional |
| `description` | `--description` | optional |
| `formalizationLevel` | `--formalization-level` | optional |
| `parameterRange` | `--parameter-range` | optional |
| `verdictBasis` | `--verdict-basis` | optional |
| `maxDepth` | `--max-depth` | integer ≥ 0 |
| `problemVerdict` | `--verdict` | one of `V:SOL` `V:RUV` `V:IMP` `V:ENC` `V:OPN` `V:UNA` |
| `verdictConfidence` | `--verdict-confidence` | float in `[0, 1]` |
| `context` `assumptions` `rules` `constants` `interpretations` `model` | `--context` … | JSON object, inline or `@file.json` |

A client-supplied `id` is always stripped — the create handler assigns identity.

> **Verdict laws.** `problemVerdict` defaults to `V:UNA` (unassessed), which has
> no preconditions. Other verdicts are gated by domain law: `V:SOL` requires
> `verdictConfidence` `1.0`; `V:OPN` requires ≥1 reference establishing openness
> (EPCL RULE V-7). Set a verdict only once those conditions hold, or the create
> returns `422 validation_failed` naming the rule.

### Examples

```bash
# minimal create, provisioning the tenant first
AUTH_ACCESS_TOKEN_SECRET="$SECRET" python scripts/create_problem.py \
    --ensure-tenant \
    --title "Irrationality of zeta(5)" \
    --domain "analytic number theory" \
    --target "Decide whether zeta(5) is irrational"

# richer create with JSON fields
AUTH_ACCESS_TOKEN_SECRET="$SECRET" python scripts/create_problem.py \
    --title "Ramsey R(4,n)" --domain combinatorics \
    --target "Tighten bounds on R(4,n)" \
    --max-depth 6 \
    --assumptions '{"graphs": "finite simple"}' \
    --context @./context.json

# take the whole body from a file, override one field from a flag
python scripts/create_problem.py --from-json @./problem.json --title "Override"

# preview the assembled body without writing
python scripts/create_problem.py --dry-run --title T --domain D --target G

# safe retry: a repeated Idempotency-Key replays the original create
python scripts/create_problem.py --idempotency-key my-key-1 --title T --domain D --target G
```

`--quiet` prints only the new problem id (useful for scripting).

### Exit codes

Both CLIs share one contract — a retry helps a server error and never helps a
usage error, so the two must stay distinguishable:

| Code | Meaning | Examples |
|---|---|---|
| `0` | success | create accepted, `--dry-run`, `--scaffold`, `--list-templates` |
| `1` | server/HTTP error | connection refused, `422 validation_failed`, tenant provisioning rejected, any failed seed row |
| `2` | bad CLI input | unknown `--template`, malformed inline JSON or unreadable `@file`, `--from-json` that is not an object, missing required field, no credential, unknown flag, malformed seeds file |

Implementation note: input errors raise `CliInputError`, which `main()` converts
to exit `2`. A bare `raise SystemExit("error: ...")` exits **1** and must never
be used for input errors. The contract is executed and asserted in
[`test/scripts/python-cli-contract.test.ts`](../test/scripts/python-cli-contract.test.ts).

---

## `seed_problems.py` — diverse corpus

Loads [`seeds/problems.json`](./seeds/problems.json) — 12 well-posed decision
targets spanning distinct domains — and creates each one. Re-runs are safe: every
problem is sent with a **stable `Idempotency-Key` derived from a SHA-256 of its
title**, so the server replays the original create instead of inserting a
duplicate (`/problems` has no content-dedup gate, unlike `/claims` and `/facts`).

```bash
# seed everything, provisioning the tenant first
AUTH_ACCESS_TOKEN_SECRET="$SECRET" python scripts/seed_problems.py \
    --ensure-tenant --tenant-id problem_studio_seed

# preview the corpus without writing
python scripts/seed_problems.py --dry-run

# point at a different corpus file
python scripts/seed_problems.py --seeds ./my-corpus.json --ensure-tenant
```

The seed file is a `{ "problems": [...] }` wrapper (a bare array is also
accepted). Each entry uses the camelCase keys of the create schema; keys
starting with `_` (e.g. `_disclaimer`, `_note`) are documentation-only and are
never sent.

### Seeded domains

`analytic number theory` · `combinatorics` · `computational complexity` ·
`number theory` · `geometric topology` · `graph theory` · `quantum complexity` ·
`approximation algorithms` · `lattice cryptography` · `distributed systems` ·
`learning theory` · `set-theoretic algebra`

Every seed omits `problemVerdict` (defaults to `V:UNA`) and carries no fabricated
reference — see the `_disclaimer` note inside the file.

Per-row failures are reported with the full `ER:*` envelope and do not abort the
run; the final line is `seeded <n>/<total> problem(s); <f> failed`. Exit code is
`0` only when all rows succeed, `1` when any row failed, and `2` when the seeds
file itself is unreadable or malformed (see [Exit codes](#exit-codes)).

---

## Error envelopes

Both tools render the server's RFC 9457 `application/problem+json` body, including
the agent-actionable `remediation` and `violations`:

```
HTTP 422 — validation_failed
  detail: V:SOL requires verdictConfidence 1.0
  violation /problemVerdict: domain-rule (expected V:SOL requires verdictConfidence 1.0)
  remediation: {"action": "correct_field"}
  request id: req-1p
```

---

← Back to the [project README](../README.md).
