---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Opus 4.8 via Claude Code"
  date: "2026-06-07"
---

# Idea-Lineage GraphQL API

## Disclaimer

This work is subject to the methodological caveats and commitments described in [@DISCLAIMER.md](../DISCLAIMER.md).
> No statement or premise not backed by a real logical definition or verifiable reference should be taken for granted.

[`scripts/graphql_api.py`](../scripts/graphql_api.py) serves the idea-lineage corpus
(`static/refs/**/*.ttl`) as a typed, **introspectable GraphQL endpoint** so any AI agent
(or GraphQL client) can navigate the mathematicians data without bespoke glue.

## Run

```bash
pip install --user graphql-core flask           # one-time (Flask may already be present)
npm run serve:graphql                            # or: python3 scripts/graphql_api.py
#   → http://127.0.0.1:8000/graphql
python3 scripts/graphql_api.py --selftest        # run sample queries, no server
python3 scripts/graphql_api.py --port 9000 --host 0.0.0.0
```

Endpoints:

| Route | Purpose |
|---|---|
| `POST /graphql` | the GraphQL endpoint (`{query, variables, operationName}`) |
| `GET /graphql` | a zero-dependency browser query explorer |
| `GET /sdl` | the schema as SDL (plain text) — grab the surface without introspection |
| `GET /healthz` | `{ok, instances}` |
| `GET /` | service info + an example `curl` |

Responses set permissive CORS, so browser-based agents can call it directly.

## Docker (with live data reload)

The `graphql` service is part of the main [`docker-compose.yml`](../docker-compose.yml), and also
available standalone (API only, no db/fuseki) via [`docker-compose.graphql.yml`](../docker-compose.graphql.yml):

```bash
docker compose up -d graphql                          # API only, from the main compose
docker compose up                                     # the whole stack incl. the API
docker compose -f docker-compose.graphql.yml up --build   # standalone, API only
#   → http://localhost:8000/graphql
```

The host corpus is bind-mounted read-only into the container. A built-in watcher polls
`static/refs/**/*.ttl` and **hot-reloads the in-memory corpus** whenever a file is added,
changed, or removed — so new instances (e.g. ones the Problem Studio tool writes into
`generated/`) become queryable within a few seconds, **with no restart and no image rebuild**.
You can also force it: `curl -X POST localhost:8000/reload`.

Tunables (env or compose): `PORT`, `REFS`, `WATCH_INTERVAL` (seconds, default 3),
`GRAPHQL_PORT` (host port). To disable polling, run the script with `--no-watch`. Reload is
atomic (the new corpus is built fully, then swapped) so queries never see a half-loaded state;
a parse error in a new file is logged and the previous corpus keeps serving.

Plain `docker run`:

```bash
docker build -f Dockerfile.graphql -t idea-lineage-graphql .
docker run --rm -p 8000:8000 -v "$PWD/static/refs:/app/static/refs:ro" idea-lineage-graphql
```

The image bakes in a baseline copy of the corpus, so it also runs standalone without a mount
(but then new data requires a rebuild — mount the volume for live reload).

## How an AI navigates it

The schema is self-describing: every type and field carries a description, reachable via the
standard `__schema` introspection query or `GET /sdl`. Start points:

```graphql
{ stats { instances breakthroughs nationalities yearRange meanConfidence anomalies } }

{ mathematician(slug: "gauss") {
    name birthYear nationality affiliation awards bio
    breakthroughs { name year workTitle
      primaryOperator { code label } secondaryOperator { code } generativeSource { code } }
    buildsOn { name } influences { name }
    lineage { nodeCount edgeCount nodes { id kind degree } edges { source target type quality confidence } }
    anomalies
} }

# filter + sort + search
{ mathematicians(nationality: "German", operator: "SBO-4", sort: NODES, limit: 5) { name nodeCount } }
{ search(query: "topology", limit: 5) { name } }

# the cross-instance influence network
{ network { edges { fromSlug toSlug } } }

# the vocabularies
{ operators { code label kind usageCount } }
{ qualityStatuses { code label strengthRank edgeCount } }
{ domains { name mathematicianCount } }
```

Navigation links every dimension: `Mathematician → breakthroughs → primaryOperator`,
`Mathematician → buildsOn / influences → Mathematician`, `Mathematician → lineage → edges`,
and `Query.network` for the whole import graph. `operator:` accepts `"SBO-4"`, `"SBO_4"`, or
`"sbo4"`; `mathematician` resolves by `slug` or by `name`.

## Architecture

The API and the [dossier generator](./idea-lineage-dossier.md) share **one parser** —
[`scripts/corpus.py`](../scripts/corpus.py), an rdflib-only data layer with the typed model
(`Mathematician`, `Breakthrough`, `Connection`, `Vocab`, `Corpus`) and `build_corpus()`. There is
no duplicate extraction logic, so the GraphQL surface and the PDF can never drift apart. The
corpus is scanned recursively, so `static/refs/instances/`, `static/refs/generated/`, and the
ontology files under `static/refs/schemas/` are all picked up regardless of layout.

Stack: `graphql-core` (spec-compliant execution + introspection), `flask` (HTTP), `rdflib` (parse).

## PALS's Law

The corpus is LLM-authored. Every `Mathematician` exposes the parser's `anomalies`, and
`stats.anomalies` totals them. Treat all field values as the corpus's own asserted, unverified
claims — verify against primary sources before relying on any of them.

---

[↑ Back to the repository README](../README.md) · [Dossier generator](./idea-lineage-dossier.md)
