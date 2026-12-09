---
disclaimer:
  notice: >-
    No information within this document should be taken for granted.
    Any statement or premise not backed by a real logical definition
    or verifiable reference may be invalid, erroneous, or a hallucination.
  generated_by: "Claude Fable 5.2 and Claude Opus 5.5 via Claude Code"
  date: "2026-12-09"
---

# Ledger integrity

Part of the [frame-problem-solving skill](../SKILL.md). Read this when a claim
changed and you did not change it, when you want to know whether the record
still supports what it stores, or before you trust a count of zero. The guide
for people is
[docs/guides/ledger-integrity.md](../../../../docs/guides/ledger-integrity.md).

## When the system changes a claim underneath you

Not every change has an author. The sweep demotes a claim whose support
collapsed; resolving a conflict lifts a quarantine; scheduled reconciliation may
act on a divergence. Each is recorded in the audit log as a row with **no
`changedByAgentId`** and a `systemActor` instead:

```http
GET /claim-audit-log?limit=200
```

```jsonc
{ "previousQualityStatus": "VRF", "newQualityStatus": "OPN",
  "systemActor": "sweep", "law": "ADR-0011:evidence-lifecycle",
  "reason": "…", "metadata": { "causes": ["<the voided evidence ids>"] } }
```

Branch on `systemActor` being present. There is nobody to ask, so resolve `law`
at `GET /frame/laws` and read `metadata.causes` for the rows responsible.
Exactly one actor is named on every row — never both, never neither — and a
database constraint holds that, not only application code.

Claims also carry `writePath`: `'api'` if the row came through this service,
`'direct'` if it did not, absent if it predates v9.3.0. A `'direct'` row means
something wrote around the gates, and none of the laws were checked for it.

## Checking the record still supports itself

The write gates check each write going in, not the state the writes leave
behind. Reconciliation asks the second question: given what is stored right now,
does the record still support it?

```http
POST /problems/{id}/reconcile
{ "posture": "report" }

GET /problems/{id}/conformance-findings?state=open
```

Run it after a session that voided evidence, resolved a contradiction or
superseded a claim. It is **report-only** unless the operator enabled
enforcement, so it is safe: nothing is mutated, and you get divergences keyed by
law. Asking for `"posture": "enforce"` on a server that has not enabled it is
refused rather than quietly downgraded, so a `200` always means what it says.

A deployment may also reconcile on a schedule, so a claim you left divergent can
be demoted between your sessions. The audit row (`systemActor: "reconcile"`) is
how you find out why.

## Read zero carefully

`GET /frame/laws` reports `coverage`, and `GET /system/state` reports
`divergence.uncheckedLaws`. Both name laws that no detector decides. **Zero
findings for those laws means unchecked, not clean**: they are enforced on the
HTTP write path and nowhere else, so a row that got in another way is reported
by nothing. Most of the laws are in that list; read the live count rather than
trusting a number written here.

What the database itself holds is narrower than the gates. It refuses a proved
claim with no supporting evidence, a refuted one with no contrary evidence, an
illegal (status, phase) pair, and a self-referencing relationship — and that is
close to all. Evidence *grade*, strength floors, the verification-record clause,
cycles longer than one edge, and undisposed premises are held by the API alone.
No law is fully held by a constraint (`fullBackstops` is `0`), so do not read
`withBackstop` as protection.
