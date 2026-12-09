---
title: "ADR-0005: Resolvable Evidence — doc-ray / scrapper Source Locators"
status: accepted
date: "2026-08-13"
deciders: ["FRAME maintainers", "operator"]
supersedes: []
superseded_by: []
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5 via Claude Code"
  date: "2026-08-13"
---

# ADR-0005: Resolvable Evidence — doc-ray / scrapper Source Locators

| | |
|---|---|
| **Status** | Accepted (operator choice 2026-08-13: "resolver + verification" over provenance-only) |
| **Date** | 2026-08-13 |
| **Related** | [`PURPOSE.md`](../../PURPOSE.md) ("scattered evidence becomes linked"), ADR-0003 (claim transition matrix), `frame-method.md` §0/§3.1 (Verification Law, GT-4), `src/infrastructure/source-resolver.ts`, `src/application/quotations/resolve-route.ts` |
| **Scope** | How a Quotation cites a machine-resolvable source and how that citation is mechanically checked |

## 1. Context

`Quotation.locator` was free text and `Work.url`/`doi` are unverified strings, so
`E:REF` evidence was trust-me data — against the grain of the Verification Law,
which everywhere else demands a tool call behind every evidence tag. Two source
systems already run beside the studio: **doc-ray** (documents with sentence-precise
citation handles: document id + ordinal range + char offsets, GraphQL API) and
**scrapper** (captured web pages with stable capture ids, REST API). Problem-studio's
architecture mandates URL-hook-only integration with external services
(`only-url-hooks` CI guard; the canonical-extractor / OWL-reasoner pattern).

## 2. Decision

1. **`Quotation.sourceLocator`** — an optional, discriminated structured pointer:
   `{system:"doc-ray", documentId, ordinalStart, ordinalEnd, charStart?, charEnd?}` or
   `{system:"scrapper", captureId, url?, sha256?}`. Free-text `locator` stays for
   physical sources. Unknown systems are a 422, not data.
2. **URL hooks** — `DOC_RAY_URL` and `SCRAPPER_URL` env vars; plain-fetch adapters in
   `src/infrastructure/source-resolver.ts` (no vendor SDK; typed failures:
   `unconfigured | unreachable | not-found | bad-response`).
3. **`POST /quotations/{id}/resolve`** — fetches the cited span
   (doc-ray: `document.sentences(fromOrdinal,toOrdinal)` joined; scrapper:
   `/api/text-content?content_id=…`), checks whitespace-insensitive, case-sensitive
   containment of the quotation body, then atomically records:
   - the quotation stamp: `resolvedAt` / `resolvedMatch` / `resolvedDigest`
     (sha256 of the span; all three server-set, never writable),
   - a **GT-4 GateRecord** (`tool: TL:STO`, `producesEvidence: E:REF`) carrying the
     query (`doc-ray:<id>#<from>-<to> ⊇ quotation <id>?`) and the match/mismatch result,
   - a **`QuotationResolved`** outbox event.
4. **An unreachable or unconfigured source records nothing** and fails with
   `external_service_failed` (502): a gate record without a real tool call would
   itself violate the Verification Law.

## 3. What resolution means — and does not mean

A match proves **quote fidelity**: the cited span contains the quoted words. It does
NOT verify the claim the quotation supports — claim verification remains a distinct
act (a `Verification` row, ADR-0003/v2 laws) that can now cite the GT-4 gate record
as its literature check. Mismatches are recorded as honestly as matches.

## 4. Alternatives considered

- **Provenance-only linking** (structured locator, no resolver): rejected by the
  operator — an unresolvable locator is prettier free text; the system itself could
  not trust it.
- **Embedding doc-ray/scrapper clients as SDK dependencies**: rejected — violates the
  operator-owned URL-hook architecture and the no-provider-SDK guard.
- **Auto-verifying claims on quote match**: rejected — conflates quote fidelity with
  claim truth (see §3).

## 5. Consequences

- `E:REF`/`E:RCL` evidence chains become mechanically checkable end to end:
  scrapper capture → doc-ray document → Quotation → Evidence → Claim.
- Migration `drizzle/0031_gray_falcon.sql` (nullable columns; no backfill).
- The API grows one non-CRUD operation (`ResolveQuotation`), reflected in the SDK/MCP
  surfaces at the next spec pin.
- Ingest automation (scrapper capture → doc-ray ingest → Work/Quotation creation) is
  deliberately out of scope here; locators are set by clients today.

## 6. Addendum (2026-08-13, same day): MCP transport for doc-ray

§2.2 assumed doc-ray's GraphQL is reachable wherever the studio runs. The managed
doc-ray deployment (`https://doc-ray.com`) falsified that assumption: its posture is
"anonymous API off"; the public origin serves the session-authed webapp (GraphQL
POSTs get a CSRF 400), and the only public **machine** surface is the Bearer-authed
MCP endpoint at `/mcp` (verified live 2026-08-13: `POST /graphql` → 400 CSRF,
`POST /mcp` unauthenticated → 401 + OAuth resource metadata).

Decision: the doc-ray adapter gains a second transport, selected by configuration —
same locator, same ref format (`doc-ray:<id>#<from>-<to>`), same digest and
gate-record wording (transport-invariant by construction, `docRayResolution()`):

- **`DOC_RAY_MCP_URL`** (+ optional **`DOC_RAY_MCP_TOKEN`**) — Streamable-HTTP MCP:
  `initialize` → `tools/call read_document_sentences(document_id, from_ordinal,
  to_ordinal)`, plain fetch in `src/infrastructure/mcp-client.ts` (no MCP SDK —
  the URL-hook rule extends to protocol clients). Takes precedence when both
  hooks are set. Tolerates JSON and SSE responses; prefers `structuredContent`,
  falls back to JSON-in-text blocks (FastMCP list returns).
- **`DOC_RAY_URL`** — the original GraphQL hook, still correct for self-hosted
  doc-ray stacks (their `/graphql` is directly reachable in-network).

MCP failure taxonomy maps onto the existing typed failures (`network` →
`unreachable`; HTTP/RPC/tool errors → `bad-response`, 401 messages name the missing
token; empty row set → `not-found`), so `resolve-route` and its 502 contract are
untouched. Scrapper is unchanged — its REST API has no managed deployment.

Verified end to end by `scripts/e2e-live-resolve.ts` (see
`docs/guides/resolvable-evidence-e2e.md`): live doc-ray MCP + scrapper REST, match,
mismatch, and gate-record assertions against a deployed studio.
