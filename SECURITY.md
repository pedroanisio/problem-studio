---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 5.5 via Claude Code"
  date: "2026-12-09"
---

# Security Policy

## Reporting a vulnerability

**Do not open a public issue for a security problem.** Report it privately
through GitHub's private vulnerability reporting:
<https://github.com/pedroanisio/problem-studio/security/advisories/new>.

Include what you found, how to reproduce it, and what an attacker gains. A fix
is credited to the reporter in the [CHANGELOG](./CHANGELOG.md) unless they ask
otherwise. This is a single-maintainer project: there is no bounty and no
guaranteed response time.

## Supported versions

Only the latest release on `main` receives security fixes. There are no
maintained release branches.

## What counts

Anything that breaks one of these properties is in scope:

- **Tenant isolation.** Postgres row-level security scopes every read and write
  to one tenant. A request that reads or writes another tenant's rows is a
  vulnerability.
- **Authentication.** Every business route requires a bearer token or an
  `x-api-key`. A route that acts without one, or a way to forge a token, is a
  vulnerability.
- **Ledger integrity.** A claim earns a proved status only through admissible
  evidence. A write that skips a FRAME gate is a correctness bug; one that an
  unprivileged caller can trigger on purpose is a vulnerability.
- **PII.** Agent PII is encrypted at rest (AES-256-GCM) and redacted from logs.
  A path that stores or logs it in plaintext is a vulnerability.

Out of scope: findings that require operator-level access you already have
(the `ops_admin` role, the database, the host), and the development defaults
below when the stack is run as documented.

## Deployment defaults

The repository ships a development stack. It is safe on a workstation and
**not** a production configuration.

| Default | Why it is safe locally | Before exposing the stack |
|---|---|---|
| Every port in `docker-compose.yml` binds to `127.0.0.1` | Nothing is reachable from another machine | Expose only the API, through the tunnel overlay (`make tunnel-up`, which refuses unsafe configurations) or a reverse proxy |
| `AUTH_ACCESS_TOKEN_SECRET` and `PII_ENCRYPTION_KEY_BASE64` have no committed value | `make env` generates random values into the untracked `.env` | Keep `.env` out of version control; rotate if it leaks |
| Postgres `postgres/postgres`, Fuseki `admin/admin` | Reachable only from the host and the compose network | Change both; never publish either port |
| `DEMO_MODE` is off | `/demo` does not exist | Turning it on lets anonymous callers create real tenants |

The server enforces part of this itself: it refuses to boot when the signing
secret or the PII key is a value this repository has ever published, and, with
`NODE_ENV=production` (as in the image), when the signing secret is shorter
than 32 characters or the PII key does not decode to 32 bytes. See
[deployment-secrets.ts](./src/application/auth/deployment-secrets.ts).

The signing secret matters most: it signs `local.*` bearer tokens, including
`ops_admin` ones. Anyone who holds it controls every tenant on the instance.
For a multi-user deployment, configure `JWKS_URI` and verify tokens from an
identity provider instead.
