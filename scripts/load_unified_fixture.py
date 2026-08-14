#!/usr/bin/env python3
"""Load a FRAME "_unified" fixture into a running Problem Studio API.

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
error. The fixture is LLM-authored, untrusted data. This loader does NOT
re-implement validation client-side; it relies on the server's Zod/domain
laws (the verification layer) to reject malformed rows, and reports every
rejection verbatim instead of swallowing it.

Why this is not a single POST
-----------------------------
The API has no "ingest this whole document" endpoint. The unified fixture is a
FRAME knowledge graph that must be replayed through the uniform frame_core CRUD
surface, which imposes three non-trivial constraints:

  1. Server-assigned identity. Create handlers ALWAYS mint a fresh UUID and the
     request schemas are strict() — the fixture's own ids (e.g.
     "claim:reduction") cannot be sent. We therefore POST parents first, capture
     the returned UUIDs, and rewrite every child reference (problemId, agentId,
     claimId, clauseId, id arrays, ...) through an id-remap table.

  2. Claim/evidence circular law. A VRF (verified) claim is rejected on create
     unless supporting evidence already exists — but evidence references the
     claim. We break the cycle: create each claim in the conjecture state
     (CNJ x ACT, which the state machine permits with no evidence), insert the
     evidence, then PATCH the claim up to its real qualityStatus. The verified
     upgrade also transitions the audited lifecycleStatus field, so the PATCH
     carries changedByAgentId (state-transition provenance is never inferred).

  3. Dependency ordering. problem -> agents/works/facts -> claims -> evidence
     -> obstructions/constructions/reductions -> clauses -> clause updates
     -> direction/status/process records -> trials -> proposed trials -> gate
     records -> structural scan -> review/tooling/archive records.

Sections of the fixture that have no CRUD endpoint (_confidence, _merge,
_ingest) are NOT silently dropped: they are listed explicitly in the final
report.

Auth
----
The server accepts a local HMAC bearer token of the form
``local.<base64url(payload)>.<hex hmac-sha256>`` signed with the
``AUTH_ACCESS_TOKEN_SECRET`` the server was started with. This script mints one
with the researcher role. Set the same secret here (flag or env) as on the
server, e.g.:

    AUTH_ACCESS_TOKEN_SECRET=dev-secret npm run dev          # server
    AUTH_ACCESS_TOKEN_SECRET=dev-secret \
        python scripts/load_unified_fixture.py               # this loader

Usage
-----
    python scripts/load_unified_fixture.py \
        [--base-url http://localhost:8086] \
        [--fixture static/fixture/frame-book-ramsey-4n-2_unified.json] \
        [--secret <AUTH_ACCESS_TOKEN_SECRET>] \
        [--roles researcher,admin] [--tenant-id problem_studio_fixture] \
        [--dry-run]

Stdlib only — no third-party dependencies.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Iterable

DEFAULT_FIXTURE = "static/fixture/frame-book-ramsey-4n-2_unified.json"
# The documented deployment is the bundled Docker stack, which publishes the
# container's :8080 on HOST port 8086 (docker-compose.yml). The default therefore
# points at 8086. `npm run dev` serves on :8080 instead — pass
# `--base-url http://localhost:8080` (or `API_BASE_URL`) when targeting it.
DEFAULT_BASE_URL = "http://localhost:8086"

# Fixture key -> (CRUD resource path, shape). Order IS the load order and
# encodes the foreign-key dependency chain (parents before children).
# Covers every section across the FRAME unified-fixture family (book-ramsey,
# hadamard, …); a fixture missing a section simply skips it. Sections that map
# to the same resource (e.g. the direction frontiers -> /directions, the summary
# trials -> /trials) are loaded together. Order encodes the FK dependency chain.
LOAD_PLAN: list[tuple[str, str, str]] = [
    ("problem", "problems", "single"),
    ("agents", "agents", "list"),
    ("works", "works", "list"),
    ("facts", "facts", "list"),
    ("claims", "claims", "list"),  # phase A: forced to the conjecture state
    ("claimRelationships", "claim-relationships", "list"),  # refs claims (DAG-checked)
    ("evidence", "evidence", "list"),
    ("obstructions", "obstructions", "list"),
    ("constructions", "constructions", "list"),
    ("reductions", "reductions", "list"),
    ("formalModels", "formal-models", "list"),
    ("clauses", "clauses", "list"),
    ("clauseStatusUpdates", "clause-status-updates", "list"),
    # Direction frontiers (all map to /directions; business key (problemId, directionId)).
    ("directionFrontier", "directions", "list"),
    ("proposedDirectionFrontier", "directions", "list"),
    ("nextDirectionFrontier", "directions", "list"),  # hadamard: next-iteration directions
    ("statusCorrections", "status-corrections", "list"),
    ("watchConditions", "watch-conditions", "list"),
    ("observations", "observations", "list"),  # refs directions + agents
    ("resumption", "resumptions", "single"),
    # A Session references the resumption and is referenced (sessionId) by gate
    # records, proposed trials and the structural scan — so it loads after the
    # resumption and before all of them.
    ("session", "frame-sessions", "single"),
    ("attackPlan", "attack-plans", "single"),
    ("trials", "trials", "list"),
    ("sessionSummaryTrials", "trials", "list"),  # hadamard: summary trials share the trials schema
    ("proposedTrials", "proposed-trials", "list"),
    # Superseded proposed trials share the proposed-trials schema. They are
    # loaded into /proposed-trials with the supersededAt marker set (sourced
    # from _merge.unifiedAt) so the API distinguishes them from active
    # proposals — `superseded_at IS NULL` selects the live frontier.
    ("supersededProposedTrials", "proposed-trials", "list"),
    ("gateRecords", "gate-records", "list"),
    ("structuralScan", "structural-scans", "single"),
    ("breakthroughClassifications", "breakthrough-classifications", "list"),  # B6 — refs trials
    ("reviewPatch", "review-patches", "single"),
    ("toolingUpdate", "tooling-updates", "single"),
    ("supersededEntities", "archived-records", "list"),
]

# qualityStatus values whose create is evidence-gated: load the claim in the
# conjecture state first, then upgrade after its evidence exists.
EVIDENCE_GATED_STATUS = {"VRF", "DRV", "RFT"}
SAFE_CREATE_STATUS = "CNJ"  # legal with any lifecyclePhase, requires no evidence

# problemVerdict values whose create is evidence-gated (EPCL entailment gate):
# V:IMP needs cited provenance, V:ENC a covering existence proof, V:OPN ≥1
# reference. None of that exists when the problem row is created first, so we
# create the problem at the default V:UNA and PATCH the verdict up once its
# references/works/models are loaded — the same defer-then-upgrade pattern used
# for evidence-gated claims above.
JUDGMENT_VERDICTS = {"V:IMP", "V:ENC", "V:OPN"}


class ApiError(Exception):
    def __init__(self, status: int, body: str):
        super().__init__(f"HTTP {status}: {body}")
        self.status = status
        self.body = body


# ── auth ──────────────────────────────────────────────────────────────────────
def mint_local_token(secret: str, roles: list[str], sub: str, tenant: str, ttl: int) -> str:
    """Build a `local.<payload>.<sig>` bearer the server's auth.ts accepts."""
    payload = {
        "sub": sub,
        "tenant_id": tenant,
        "role": roles[0] if roles else "",
        "roles": roles,
        "iat": int(time.time()),
        "exp": int(time.time()) + ttl,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    seg = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
    signing_input = f"local.{seg}"
    sig = hmac.new(secret.encode("utf-8"), signing_input.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{signing_input}.{sig}"


# ── http ──────────────────────────────────────────────────────────────────────
class Client:
    """Minimal JSON client with per-principal rate-limit handling.

    The API enforces a token-bucket write limit per principal (default 20 rps)
    and returns 429 + `Retry-After` when the bucket is empty. We (a) pace writes
    just under the limit to avoid tripping it, and (b) honor 429/Retry-After with
    bounded retries as a backstop, so a bulk load completes instead of dropping
    ~90% of its rows.
    """

    def __init__(self, base_url: str, token: str, min_interval: float = 0.07, max_retries: int = 6):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.min_interval = min_interval  # ~14 rps, comfortably under the 20 rps bucket
        self.max_retries = max_retries
        self._last_write_at = 0.0

    def _request(self, method: str, path: str, body: Any | None = None) -> Any:
        url = self.base_url + path
        data = json.dumps(body).encode("utf-8") if body is not None else None
        is_write = method in ("POST", "PATCH", "PUT", "DELETE")
        for attempt in range(self.max_retries + 1):
            if is_write and self.min_interval > 0:
                wait = self.min_interval - (time.monotonic() - self._last_write_at)
                if wait > 0:
                    time.sleep(wait)
            req = urllib.request.Request(url, data=data, method=method)
            req.add_header("authorization", f"Bearer {self.token}")
            if data is not None:
                req.add_header("content-type", "application/json")
            try:
                with urllib.request.urlopen(req) as resp:
                    text = resp.read().decode("utf-8")
                    self._last_write_at = time.monotonic()
                    return json.loads(text) if text else None
            except urllib.error.HTTPError as exc:
                self._last_write_at = time.monotonic()
                if exc.code == 429 and attempt < self.max_retries:
                    retry_after = exc.headers.get("Retry-After") if exc.headers else None
                    try:
                        delay = float(retry_after) if retry_after else 1.0
                    except ValueError:
                        delay = 1.0
                    time.sleep(min(delay, 5.0))
                    continue
                raise ApiError(exc.code, exc.read().decode("utf-8", "replace")) from None
        raise ApiError(429, "rate limit: exhausted retries")  # unreachable in practice

    def get(self, path: str) -> Any:
        return self._request("GET", path)

    def post(self, path: str, body: Any) -> Any:
        return self._request("POST", path, body)

    def patch(self, path: str, body: Any) -> Any:
        return self._request("PATCH", path, body)


# ── openapi-driven field allow-lists (drift-proof) ────────────────────────────
def load_create_fields(client: Client) -> dict[str, set[str]]:
    """Map resource path -> the set of fields its POST body accepts.

    Read from the live /openapi.json so the loader tracks the server's actual
    create schemas instead of a hand-maintained copy that could drift.
    """
    spec = client.get("/openapi.json")
    schemas = spec.get("components", {}).get("schemas", {})
    paths = spec.get("paths", {})
    out: dict[str, set[str]] = {}
    for path, ops in paths.items():
        post = ops.get("post") if isinstance(ops, dict) else None
        if not post:
            continue
        resource = path.lstrip("/")
        if "/" in resource:  # only top-level collection POSTs, e.g. "/claims"
            continue
        ref = (
            post.get("requestBody", {})
            .get("content", {})
            .get("application/json", {})
            .get("schema", {})
            .get("$ref")
        )
        if not ref:
            continue
        name = ref.rsplit("/", 1)[-1]
        props = schemas.get(name, {}).get("properties", {})
        if props:
            out[resource] = set(props.keys())
    return out


def provision_target_tenant(base_url: str, secret: str, tenant: str, owner_user_id: str, ttl: int) -> None:
    """Ensure the fixture tenant exists before application-plane writes."""
    ops_token = mint_local_token(secret, ["ops_admin", "admin"], "fixture-loader-ops", "ops-tenant", ttl)
    admin = Client(base_url, ops_token)
    try:
        admin.post(
            "/admin/tenants",
            {
                "id": tenant,
                "name": f"Fixture loader tenant {tenant}",
                "plan": "fixture",
                "ownerUserId": owner_user_id,
            },
        )
    except ApiError as exc:
        if exc.status != 409:
            raise


# ── id remapping ──────────────────────────────────────────────────────────────
def remap(value: Any, id_map: dict[str, str]) -> Any:
    """Recursively replace any fixture id that now has a server id."""
    if isinstance(value, str):
        return id_map.get(value, value)
    if isinstance(value, list):
        return [remap(v, id_map) for v in value]
    if isinstance(value, dict):
        return {k: remap(v, id_map) for k, v in value.items()}
    return value


def project(item: dict[str, Any], allowed: set[str] | None) -> dict[str, Any]:
    """Keep only fields the create schema accepts (server is strict)."""
    if allowed is None:
        return {k: v for k, v in item.items() if k != "id"}
    return {k: v for k, v in item.items() if k in allowed}


# ── loader ────────────────────────────────────────────────────────────────────
class Loader:
    def __init__(self, client: Client, create_fields: dict[str, set[str]], dry_run: bool):
        self.client = client
        self.create_fields = create_fields
        self.dry_run = dry_run
        self.id_map: dict[str, str] = {}
        self.created = 0
        self.failed = 0
        self.errors: list[str] = []
        # (server claim id, target qualityStatus) upgrades deferred to phase B
        self.claim_upgrades: list[tuple[str, str]] = []
        self.agent_server_id: str | None = None
        self.problem_server_id: str | None = None
        self.problem_fixture_id: str | None = None
        # A judgment problemVerdict (V:IMP/V:ENC/V:OPN) stripped from the problem
        # create body and re-applied via PATCH once its evidence is loaded.
        self.problem_verdict_deferred: str | None = None
        # Marker injected onto rows from the supersededProposedTrials bucket so
        # the persisted proposal records that it was superseded (and when/why).
        self.superseded_marker: dict[str, str] | None = None

    def _post_one(self, resource: str, raw: dict[str, Any], label: str) -> str | None:
        body = project(remap(raw, self.id_map), self.create_fields.get(resource))
        if self.dry_run:
            print(f"  [dry-run] POST /{resource}  ({label})")
            old_id = raw.get("id")
            if old_id:
                self.id_map[str(old_id)] = str(old_id)
                return str(old_id)
            return None
        try:
            created = self.client.post(f"/{resource}", body)
            new_id = created.get("id") if isinstance(created, dict) else None
            old_id = raw.get("id")
            if old_id and new_id:
                self.id_map[old_id] = new_id
            self.created += 1
            print(f"  ok   /{resource}  {label} -> {new_id}")
            return new_id
        except ApiError as exc:
            self.failed += 1
            msg = f"/{resource} {label}: {exc}"
            self.errors.append(msg)
            print(f"  FAIL /{resource}  {label}: HTTP {exc.status} {exc.body[:200]}")
            return None

    def load_section(self, key: str, resource: str, shape: str, items: Any) -> None:
        rows: Iterable[dict[str, Any]] = [items] if shape == "single" else items
        rows = [r for r in rows if isinstance(r, dict)]
        print(f"\n== {key} -> /{resource}  ({len(rows)} row(s))")
        for i, row in enumerate(rows):
            label = row.get("id", f"{key}[{i}]")
            if resource == "claims":
                self._post_claim(row, label)
            else:
                try:
                    prepared = self._prepare_row(key, self._mark_superseded(key, row))
                except ValueError as exc:
                    self.failed += 1
                    msg = f"{key} {label}: {exc}"
                    self.errors.append(msg)
                    print(f"  FAIL /{resource}  {label}: {exc}")
                    continue
                created_id = self._post_one(resource, prepared, label)
                if key == "problem" and created_id:
                    self.problem_fixture_id = row.get("id")
                    self.problem_server_id = created_id

    def _fixture_problem_id(self) -> str:
        if self.problem_fixture_id:
            return self.problem_fixture_id
        raise ValueError("cannot inject problemId before the fixture problem is loaded")

    def _prepare_row(self, key: str, row: dict[str, Any]) -> dict[str, Any]:
        out = dict(row)
        if key == "problem":
            verdict = out.get("problemVerdict")
            if verdict in JUDGMENT_VERDICTS:
                # Defer the gated verdict; create at the default V:UNA. The clause
                # recompute then derives an interim verdict and the final PATCH
                # restores the judgment verdict once references/proofs exist.
                self.problem_verdict_deferred = verdict
                out.pop("problemVerdict", None)
        if key == "agents":
            if out.get("type") is None and out.get("kind") is not None:
                out["type"] = {"ai": "ai_model"}.get(str(out["kind"]), out["kind"])
            out.setdefault("firstSeen", out.get("createdAt"))
            out.setdefault("lastSeen", out.get("updatedAt") or out.get("createdAt"))
        elif key == "directionFrontier":
            out.setdefault("problemId", self._fixture_problem_id())
            out.setdefault("proposed", False)
        elif key in ("proposedDirectionFrontier", "nextDirectionFrontier"):
            out.setdefault("problemId", self._fixture_problem_id())
            out["proposed"] = True
        elif key == "attackPlan":
            out.setdefault("problemId", self._fixture_problem_id())
        elif key == "supersededEntities":
            record = out.get("record")
            if not isinstance(record, dict) or not record.get("problemId"):
                raise ValueError("superseded entity record is missing record.problemId")
            out["problemId"] = record["problemId"]
            out.setdefault("originalId", record.get("id"))
        return out

    def _mark_superseded(self, key: str, row: dict[str, Any]) -> dict[str, Any]:
        """Stamp the supersession marker onto a row from the superseded bucket.

        The fixture records supersession only by which collection a proposal
        sits in, with no per-record timestamp. We source supersededAt from the
        merge provenance so the marker is a real, attributable value (not a
        load-time fabrication). Existing fields are never overwritten.
        """
        if key != "supersededProposedTrials" or self.superseded_marker is None:
            return row
        out = dict(row)
        out.setdefault("supersededAt", self.superseded_marker["at"])
        if self.superseded_marker.get("reason"):
            out.setdefault("supersedeReason", self.superseded_marker["reason"])
        return out

    def _post_claim(self, row: dict[str, Any], label: str) -> None:
        # ADR-0014 migration: pre-5.0.0 fixtures predate the falsifier flip —
        # supply a MARKED placeholder, flagged for restatement.
        if row.get("falsifier") is None:
            row = {**row, "falsifier": "pre-5.0.0 fixture row: falsifier not yet stated (ADR-0014 migration; restate before contest)"}
        """Create a claim, deferring an evidence-gated quality upgrade."""
        original_status = row.get("qualityStatus")
        body = dict(row)
        if original_status in EVIDENCE_GATED_STATUS:
            body["qualityStatus"] = SAFE_CREATE_STATUS  # legal without evidence
        new_id = self._post_one("claims", body, label)
        if new_id and original_status in EVIDENCE_GATED_STATUS:
            self.claim_upgrades.append((new_id, original_status))

    def upgrade_claims(self) -> None:
        if not self.claim_upgrades:
            return
        agent = self.agent_server_id
        print(f"\n== claim quality upgrades ({len(self.claim_upgrades)})")
        if agent is None:
            self.errors.append("claim upgrades skipped: no agent id available for changedByAgentId")
            print("  FAIL no agent id available for changedByAgentId — upgrades skipped")
            return
        for claim_id, status in self.claim_upgrades:
            # The verified upgrade transitions the audited lifecycleStatus field,
            # so provenance (changedByAgentId) is mandatory and never inferred.
            patch = {"qualityStatus": status, "changedByAgentId": agent}
            if self.dry_run:
                print(f"  [dry-run] PATCH /claims/{claim_id} -> {status}")
                continue
            try:
                if status == "VRF":
                    # Verification-record law: VRF requires a passing Verification
                    # row (Verification.verifies, result=true). The fixture's VRF
                    # status asserts the SOURCE SESSION verified the claim; record
                    # that provenance as an explicit, auditable verification made
                    # at import time — never inferred, never silent.
                    self.client.post("/verifications", {
                        "claimId": claim_id,
                        "verifiedByAgentId": agent,
                        "verifiedAt": datetime.now(timezone.utc).isoformat(),
                        "verificationMethod": (
                            "unified-fixture import: VRF status asserted by the "
                            "source artifact's session"
                        ),
                        "result": True,
                        "confidenceFromVerification": "verified",
                        "reproducible": False,
                        "notes": "minted by load_unified_fixture.py to satisfy the verification-record law",
                    })
                self.client.patch(f"/claims/{claim_id}", patch)
                print(f"  ok   /claims/{claim_id} -> {status}")
            except ApiError as exc:
                self.failed += 1
                self.errors.append(f"PATCH /claims/{claim_id} -> {status}: {exc}")
                print(f"  FAIL /claims/{claim_id} -> {status}: HTTP {exc.status} {exc.body[:200]}")

    def apply_problem_verdict(self) -> None:
        """PATCH the deferred judgment verdict now that its evidence is loaded.

        Best-effort, unlike claim upgrades: a judgment verdict (V:IMP/V:ENC/V:OPN)
        is gated on references/proofs that a PARTIAL load (e.g. a section slice)
        may legitimately omit. When the gate rejects the upgrade we leave the
        problem at its clause-derived verdict and WARN — never silently, but never
        a hard failure either, since the omission is in the input slice, not the
        load. The full fixture carries the backing and the upgrade succeeds.
        """
        if self.problem_verdict_deferred is None:
            return
        verdict = self.problem_verdict_deferred
        pid = self.problem_server_id
        print(f"\n== problem verdict upgrade -> {verdict}")
        if pid is None:
            print("  WARN no problem id available — verdict upgrade skipped")
            return
        if self.dry_run:
            print(f"  [dry-run] PATCH /problems/{pid} -> {verdict}")
            return
        try:
            self.client.patch(f"/problems/{pid}", {"problemVerdict": verdict})
            print(f"  ok   /problems/{pid} -> {verdict}")
        except ApiError as exc:
            print(
                f"  WARN /problems/{pid} -> {verdict} not applied (gate unsatisfied in this load): "
                f"HTTP {exc.status} {exc.body[:200]}"
            )

    def run(self, fixture: dict[str, Any]) -> None:
        planned_keys = {key for key, _, _ in LOAD_PLAN}
        # Derive the supersession marker for the supersededProposedTrials bucket
        # from real merge provenance, falling back to the problem's updatedAt.
        merge = fixture.get("_merge") if isinstance(fixture.get("_merge"), dict) else {}
        problem = fixture.get("problem") if isinstance(fixture.get("problem"), dict) else {}
        marker_at = merge.get("unifiedAt") or problem.get("updatedAt")
        if marker_at:
            self.superseded_marker = {
                "at": marker_at,
                "reason": merge.get("policy") or "superseded during unified merge (union-by-id)",
            }
        for key, resource, shape in LOAD_PLAN:
            if key not in fixture or fixture[key] in (None, [], {}):
                continue
            self.load_section(key, resource, shape, fixture[key])
            if key == "agents":
                # The fixture has a single authoring agent; remember its server
                # id for the changedByAgentId on claim upgrades.
                agents = fixture[key]
                if isinstance(agents, list) and agents:
                    self.agent_server_id = self.id_map.get(agents[0].get("id"))
        self.upgrade_claims()
        self.apply_problem_verdict()

        skipped = [k for k in fixture if k not in planned_keys]
        print("\n" + "=" * 60)
        print(f"Created: {self.created}   Failed: {self.failed}")
        if skipped:
            print("\nFixture sections with NO CRUD endpoint (not loaded):")
            for k in skipped:
                v = fixture[k]
                n = len(v) if isinstance(v, list) else 1
                print(f"  - {k} ({n})")
        if self.errors:
            print(f"\n{len(self.errors)} error(s):")
            for e in self.errors:
                print(f"  - {e}")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default=os.environ.get("API_BASE_URL", DEFAULT_BASE_URL))
    parser.add_argument("--fixture", default=DEFAULT_FIXTURE)
    parser.add_argument("--secret", default=os.environ.get("AUTH_ACCESS_TOKEN_SECRET", ""))
    parser.add_argument("--roles", default="researcher,admin")
    parser.add_argument("--sub", default="fixture-loader")
    parser.add_argument(
        "--tenant-id",
        "--tenant",
        dest="tenant",
        default=os.environ.get("TENANT_ID", "problem_studio_fixture"),
        help="tenant_id for the minted token, tenant provisioning, and RLS scope "
        "(env: TENANT_ID; --tenant is a deprecated alias)",
    )
    parser.add_argument("--ttl", type=int, default=3600)
    parser.add_argument("--dry-run", action="store_true", help="print the plan without writing")
    args = parser.parse_args(argv)

    if not args.secret and not args.dry_run:
        print(
            "error: AUTH_ACCESS_TOKEN_SECRET is required (pass --secret or set the env var "
            "to the same value the server was started with).",
            file=sys.stderr,
        )
        return 2

    try:
        with open(args.fixture, encoding="utf-8") as fh:
            fixture = json.load(fh)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"error: cannot read fixture {args.fixture}: {exc}", file=sys.stderr)
        return 2

    roles = [r.strip() for r in args.roles.split(",") if r.strip()]
    token = mint_local_token(args.secret or "dry-run", roles, args.sub, args.tenant, args.ttl)
    client = Client(args.base_url, token)

    create_fields: dict[str, set[str]] = {}
    if not args.dry_run:
        try:
            provision_target_tenant(args.base_url, args.secret, args.tenant, args.sub, args.ttl)
            create_fields = load_create_fields(client)
        except (ApiError, urllib.error.URLError) as exc:
            print(f"error: cannot reach API at {args.base_url} (/openapi.json): {exc}", file=sys.stderr)
            return 2

    print(f"Target: {args.base_url}   Fixture: {args.fixture}")
    loader = Loader(client, create_fields, args.dry_run)
    loader.run(fixture)
    return 1 if loader.failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
