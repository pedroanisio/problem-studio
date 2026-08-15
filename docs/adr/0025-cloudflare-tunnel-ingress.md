---
title: "ADR-0025: Cloudflare Tunnel Ingress and the Exposure Preflight"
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

# ADR-0025: Cloudflare Tunnel Ingress and the Exposure Preflight

| | |
|---|---|
| **Status** | accepted |
| **Scope** | deployment / host operations |
| **Adds** | `docker-compose.cloudflared.yml`, `scripts/check-tunnel-safety.mjs`, `make tunnel-*` |
| **Runtime behaviour** | unchanged — no API, schema or law is touched |

## Context

This box already runs several stacks side by side: problem-studio (API `:8086`,
Fuseki `:3030`, Postgres `:5432`), scrapper (`web:5006` plus workers, MinIO,
RabbitMQ), doc-ray, and four studio front-ends on `:8090`–`:8093`. doc-ray had
already established a Cloudflare Tunnel convention in
`docker-compose.cloudflared.yml`: a token-based `cloudflared` service in the
same compose project, dialling **outbound**, reaching the app over the compose
network, with routing configured dashboard-side so the overlay stays
hostname-agnostic.

problem-studio had no such overlay. What it had instead was an **ad-hoc quick
tunnel** — `cloudflared tunnel --url http://localhost:8086`, running
unsupervised for 33 hours. A quick tunnel publishes an anonymous
`*.trycloudflare.com` URL with no Access policy, and it was fronting an instance
whose `AUTH_ACCESS_TOKEN_SECRET` was still the value committed in
`docker-compose.yml`. That secret signs `local.<payload>.<sig>` bearers and
`auth.ts` accepts any well-formed one, including `role: "ops_admin"` — so the
combination let any anonymous caller provision, read or offboard every tenant.

The failure was not that someone made a bad decision. It was that exposing this
stack took one command, and nothing stood between that command and the internet.

## Decision

**1. Adopt doc-ray's overlay pattern verbatim.** `docker-compose.cloudflared.yml`
runs `cloudflared` as a compose service with no `ports:`, reaching
`http://problem_studio:8080` — the *internal* port, so the tunnel keeps working
even if the `:8086` host mapping is removed. The token is required via
`${CLOUDFLARE_TUNNEL_TOKEN:?...}`, which is exactly why it must stay a separate
overlay: Compose interpolates for the whole file at load, so folding it into the
base would break a token-less `make docker-up`.

**2. Front exactly one service.** The tunnel routes the API and nothing else.
Deliberately excluded, with reasons recorded in the overlay:

| Not routed | Why |
|---|---|
| scrapper `web:5006` | Its OpenAPI declares **no** `securitySchemes` across 31 endpoints — unauthenticated by design for in-network use. A public hostname makes it an SSRF relay. |
| Fuseki `:3030` | Unauthenticated SPARQL admin surface. |
| Postgres `:5432` | Never tunnel a database. Use `cloudflared access tcp` with an Access policy. |

Service-to-service traffic stays on the compose network. Routing
problem-studio → scrapper through Cloudflare would add an internet round trip
and a dependency on Cloudflare being reachable, to reach a container one hop
away.

**3. Gate exposure on a mechanical preflight.** `make tunnel-up` runs
`scripts/check-tunnel-safety.mjs` first and aborts on any fatal finding. It
follows the existing `check-*.mjs` convention (`check-docs`, `check-nlp`,
`check-db-generate`) — the house answer to "this invariant must not rot".

Fatal (refuses to start):

- `AUTH_ACCESS_TOKEN_SECRET` unset, equal to the committed default, or under 32
  characters.
- Any service **other than the API** publishing on a non-loopback interface — a
  datastore or admin surface reachable from the LAN bypasses the API's
  authorization completely.

Warning (proceeds):

- The API itself publishing on all interfaces. Every business route
  authenticates, so this is a bypass of *Access*, not an open door — and LAN
  clients such as the studio front-ends legitimately rely on it today.

The severity split is the point. A preflight that grades everything fatal gets
disabled, and a disabled guard is worse than none.

**4. Stop the quick tunnel.** Removed. The overlay replaces it, and an anonymous
tunnel alongside a gated one is simply a hole around the gate.

## Consequences

Exposing this stack is now a two-step action with a refusal in the middle, and
the unsafe states are asserted by a program rather than remembered by a person.

`make check-tunnel-safety` currently reports **3 fatal, 1 warning** on this host:
the unset signing secret, and Postgres and Fuseki on `0.0.0.0`. Those are
pre-existing conditions the guard now names; they are not introduced here and
are not fixed here, because binding them to loopback recreates containers and
this ADR deliberately changes no running service. The remediation is one
`docker-compose.override.yml` edit per finding, printed by the guard itself.

The API is currently reachable on the LAN and from nowhere else.

## Alternatives considered

**Keep the quick tunnel, add Access.** Quick tunnels get a random hostname per
start and cannot carry an Access policy; the hostname is the credential. Rejected.

**One tunnel for every service on the box.** Attractive — it dissolves the
host-vs-container hostname asymmetry that makes `http://web:5006` resolve from
the server and not from an operator's shell. Rejected for now because the
services differ enormously in authentication posture, and a single ingress
invites routing the unauthenticated ones "just for a moment". Per-stack overlays
keep that decision explicit, which is also what doc-ray already does.

**Fold cloudflared into the base compose.** Breaks token-less `make docker-up`,
for the reason doc-ray already documented.

## References

| Claim | Location |
|---|---|
| The pattern this follows | `../../../doc-ray/docker-compose.cloudflared.yml` |
| Overlay + exclusions | `docker-compose.cloudflared.yml` |
| Preflight | `scripts/check-tunnel-safety.mjs` |
| Targets | `Makefile` (`tunnel-up`, `tunnel-down`, `tunnel-logs`, `check-tunnel-safety`) |
| Committed default secret | `docker-compose.yml`, `AUTH_ACCESS_TOKEN_SECRET` fallback |
| Local bearer acceptance, incl. `ops_admin` | `src/generated/middleware/auth.ts` (`readLocalBearer`) |
| scrapper has no auth | its `openapi.json`: 31 paths, `securitySchemes` absent |
| In-network service hostnames | `docker-compose.override.yml` (host-local, gitignored) |
