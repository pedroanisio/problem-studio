---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-13"
---

# Resolvable evidence — live E2E runbook

Back to the repository [README](../../README.md) · design record:
[ADR-0005](../adr/0005-resolvable-evidence.md) (incl. §6 MCP transport).

`scripts/e2e-live-resolve.ts` proves the ADR-0005 loop against a **deployed**
studio and **live** source systems — no mocks, no fixtures. It provisions a
fresh tenant through the real admin control plane, creates
Problem → Work → Quotation rows, drives `POST /quotations/{id}/resolve`, and
asserts the full Verification-Law contract: match verdicts, span digests,
quotation stamps (`resolvedAt`/`resolvedMatch`/`resolvedDigest`), and the
minted **GT-4** gate records (`tool: TL:STO`, `producesEvidence: E:REF`) — for
a doc-ray match, a scrapper match, and a doc-ray **mismatch control** (a false
quote must be recorded as honestly as a true one).

## What the studio deployment needs

| Env (studio container) | Meaning |
|---|---|
| `DOC_RAY_MCP_URL` | doc-ray MCP endpoint (managed: `https://doc-ray.com/mcp`; in-network dev: `http://docray-mcp:8080/mcp`) |
| `DOC_RAY_MCP_TOKEN` | Bearer token for that endpoint (a `DOCRAY_API_TOKENS` entry or access JWT) — **secret** |
| `DOC_RAY_URL` | alternative: a self-hosted doc-ray GraphQL base (MCP hook wins when both are set) |
| `SCRAPPER_URL` | scrapper REST base (in-network dev: `http://web:5006`) |

`docker-compose.yml` passes all four through from the host-local `.env`.

**Per-tenant override (7.2.0):** `PUT /admin/tenants/{id}/model-configs/doc_ray`
(endpointUrl = the tenant's MCP surface, apiKeyEnvVar = the env var holding its
Bearer token) and `…/model-configs/scrapper` (endpointUrl = REST base;
apiKeyEnvVar + authHeaderName for auth) take precedence over these env hooks for
that tenant — quotation resolve and the sweep's recheck phase consult the enabled
tenant row first. Secrets stay in env; the API stores only the variable name.
On a dev box running the doc-ray and scrapper compose stacks, the (gitignored)
`docker-compose.override.yml` attaches the studio container to their networks
so no service needs a new host port. RLS note: doc-ray scopes reads to the
token's principal — an anonymous or wrong-principal token reads an **empty**
corpus, which resolves as `not-found`, not as a match.

## Running it

```bash
# defaults target http://127.0.0.1:8086 and this dev box's known-good content
npx tsx scripts/e2e-live-resolve.ts

# explicit target + content
STUDIO_URL=http://127.0.0.1:8086 \
E2E_DOCRAY_DOCUMENT_ID=<uuid> E2E_DOCRAY_FROM=10 E2E_DOCRAY_TO=12 \
E2E_DOCRAY_QUOTE='<verbatim sentence from that span>' \
E2E_SCRAPPER_CONTENT_ID=<id> \
E2E_SCRAPPER_QUOTE='<verbatim text from that capture>' \
npx tsx scripts/e2e-live-resolve.ts
```

Exit codes: `0` all assertions held · `1` an assertion failed · `2` setup
failure (target/provisioning), per the repository script contract.

The default content pins (dev box, 2026-08-13): doc-ray document
`1de98afd-8033-419a-8bb9-497118b8d0d3` ("Principles of Logo Design"),
ordinals 10–12; scrapper content `5682` (`https://example.com/`). If either
store is re-seeded, pass the env overrides — the script fails with exit 2/1
rather than silently passing.

## Why this is a script, not a vitest suite

It mutates a real deployment (tenants, API keys, rows in the live database)
and depends on two external stacks being up with particular content. The unit
and route suites (`test/unit/source-resolver.test.ts`,
`test/unit/mcp-client.test.ts`, `test/routes/quotation-resolve.test.ts`) cover
the same code paths hermetically; this script is the deployment-level
counterpart, run deliberately by an operator, never by CI.
