#!/usr/bin/env python3
"""Load an ISCP reasoning document (e.g. iscp.txt) into a running Problem Studio API.

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
error. Absence of output verification is a design defect, not a runtime bug.
All LLM output must be treated as untrusted and validated explicitly.

An ISCP document is LLM-authored symbolic reasoning. Its mathematical claims
(modular-form identities, "Ramanujan" citations, boundary limits, the final Ω)
are *asserted*, not *verified*. This loader therefore does NOT trust the
document: it does not re-implement validation client-side (it relies on the
server's Zod + domain laws — the verification layer — to reject malformed rows
and reports every rejection verbatim), and it imports every reasoning node as a
CONJECTURE (qualityStatus = ``CNJ``), never as a verified result. Promotion to
a verified state is a separate, evidence-gated act inside the studio.

What it does
------------
The API has no "ingest this whole document" endpoint, so the ISCP DAG is replayed
through the existing HTTP surface in foreign-key order:

    ProbDef premise   -> POST /problems            (the ec01 problem)
    ISCP author       -> POST /agents              (the reasoning agent)
    container         -> POST /studios             (+ POST /studios/{id}/sessions)
    @premise/@step/   -> POST /claims              (each node, as CNJ conjecture)
       @conclusion
    depends_on edges  -> POST /claim-relationships  (type = depends_on)

Server-assigned identity: create handlers always mint a fresh UUID and request
schemas are strict(), so the ISCP's own node ids (e.g. "DerivS5") cannot be sent.
We capture the returned UUIDs and rewrite every dependency edge through an
id-remap table. Edges whose endpoints are ISCP containers (``@reasoning``) — not
claims — are reported, not silently dropped.

Auth
----
The server accepts a local HMAC bearer token of the form
``local.<base64url(payload)>.<hex hmac-sha256>`` signed with the
``AUTH_ACCESS_TOKEN_SECRET`` the server was started with. This script mints one
with the researcher role. Set the same secret here (flag or env) as on the
server, e.g.:

    AUTH_ACCESS_TOKEN_SECRET=dev-secret npm run dev          # server
    AUTH_ACCESS_TOKEN_SECRET=dev-secret \
        python scripts/load_iscp.py                          # this loader

Usage
-----
    python scripts/load_iscp.py \
        [--base-url http://localhost:8080] \
        [--file iscp.txt] \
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
import re
import sys
import textwrap
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any, Iterable

DEFAULT_FILE = "iscp.txt"
DEFAULT_BASE_URL = "http://localhost:8080"

# ── domain mappings (validated by the server; these only pick legal enum values) ──
# ISCP node type -> frame_core claim_kind. Coarse by design: the studio's `kind`
# taxonomy is broad; a derivation step is methodological, a stated assumption is a
# postulate, the problem definition is definitional, a derived result a hypothesis.
KIND_BY_NODE = {"premise": "postulate", "step": "methodological", "conclusion": "hypothesis"}
# A premise that IS the problem statement is definitional, not a bare postulate.
PROBLEM_DEF_KIND = "definitional"
# Element logical-names that are claim-like (their text becomes a claim) vs the
# pure container (@reasoning groups claims but is not itself a claim).
CLAIM_NODES = ("premise", "step", "conclusion")
CONTAINER_NODE = "reasoning"
ALL_NODE_NAMES = set(CLAIM_NODES) | {CONTAINER_NODE}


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
    and returns 429 + `Retry-After` when the bucket is empty. We pace writes just
    under the limit and honor 429/Retry-After with bounded retries so a bulk load
    completes instead of dropping most of its rows.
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


def provision_target_tenant(base_url: str, secret: str, tenant: str, owner_user_id: str, ttl: int) -> None:
    """Ensure the target tenant exists before application-plane writes."""
    ops_token = mint_local_token(secret, ["ops_admin", "admin"], "iscp-loader-ops", "ops-tenant", ttl)
    admin = Client(base_url, ops_token)
    try:
        admin.post(
            "/admin/tenants",
            {
                "id": tenant,
                "name": f"ISCP loader tenant {tenant}",
                "plan": "fixture",
                "ownerUserId": owner_user_id,
            },
        )
    except ApiError as exc:
        if exc.status != 409:  # 409 == already provisioned, which is fine
            raise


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


def project(body: dict[str, Any], allowed: set[str] | None) -> dict[str, Any]:
    """Keep only fields the create schema accepts (server is strict)."""
    if allowed is None:
        return dict(body)
    return {k: v for k, v in body.items() if k in allowed}


# ── ISCP parsing ──────────────────────────────────────────────────────────────
def _sanitize_iscp(raw: str) -> str:
    """Make the ISCP markup parseable by a standard XML parser.

    Two ISCP-isms violate XML 1.0 and must be normalized first:
      1. Element names are ``@``-prefixed (``<@premise>``) — illegal name-start
         char. Rewrite ``<@x``/``</@x`` -> ``<at_x``/``</at_x`` (a legal name).
      2. The ``<header>`` carries pseudo-entities like ``&v1.0.2;`` — undefined
         entity refs. Escape any ``&`` that is not a real entity reference.
    """
    s = raw.replace("</@", "</at_").replace("<@", "<at_")
    s = re.sub(r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9A-Fa-f]+);)", "&amp;", s)
    return s


def _logical(tag: str) -> str:
    """Strip the synthetic ``at_`` prefix to recover the ISCP node name."""
    return tag[3:] if tag.startswith("at_") else tag


def _direct_text(el: ET.Element) -> str:
    """Text belonging to THIS node, excluding nested claim/reasoning subtrees.

    @premise/@step/@conclusion are leaves in practice, but a step could in
    principle wrap a nested @reasoning; we must not absorb a child claim's text
    into the parent. Inline annotations like ``{id: "F_ident"}`` are plain text
    and are preserved.
    """
    parts: list[str] = []
    if el.text:
        parts.append(el.text)
    for child in el:
        if _logical(child.tag) not in ALL_NODE_NAMES:
            parts.append("".join(child.itertext()))
        if child.tail:
            parts.append(child.tail)
    return "".join(parts)


def _clean_statement(text: str) -> str:
    """Dedent, trim, and collapse blank-line runs while preserving math layout."""
    dedented = textwrap.dedent(text).strip()
    lines = [ln.rstrip() for ln in dedented.splitlines()]
    out: list[str] = []
    blank = 0
    for ln in lines:
        if ln.strip() == "":
            blank += 1
            if blank > 1:
                continue
        else:
            blank = 0
        out.append(ln)
    return "\n".join(out).strip()


class IscpNode:
    """One claim-bearing ISCP node (premise / step / conclusion)."""

    def __init__(self, kind_name: str, el: ET.Element, domain: str | None):
        self.kind_name = kind_name  # "premise" | "step" | "conclusion"
        self.id: str | None = el.get("id")
        self.type = el.get("type")
        self.conf = el.get("conf")
        self.justification = el.get("justification") or el.get("justification_level")
        self.depends_on = [d.strip() for d in (el.get("depends_on") or "").split(",") if d.strip()]
        self.domain = el.get("domain") or domain
        self.statement = _clean_statement(_direct_text(el))


class IscpDocument:
    def __init__(self, text: str):
        sanitized = _sanitize_iscp(text)
        try:
            self.root = ET.fromstring(sanitized)
        except ET.ParseError as exc:
            raise ValueError(f"ISCP document is not parseable as XML after sanitization: {exc}") from exc
        self.meta = self._first_attrs("meta")
        self.protocol = self._first_attrs("protocol")
        self.iscp_version = self.root.get("version")
        context = self._first("context")
        self.context_domain = context.get("domain") if context is not None else None
        top_reasoning = self._first("at_reasoning")
        self.reasoning_id = top_reasoning.get("id") if top_reasoning is not None else None
        self.validation_level = top_reasoning.get("validation_level") if top_reasoning is not None else None
        self.reasoning_domain = top_reasoning.get("domain") if top_reasoning is not None else None
        header = self._first("header")
        self.header = (header.text or "").strip() if header is not None else None
        self.nodes: list[IscpNode] = []
        self._walk(self.root, self.context_domain or self.reasoning_domain)

    def _first(self, tag: str) -> ET.Element | None:
        for el in self.root.iter():
            if el.tag == tag:
                return el
        return None

    def _first_attrs(self, tag: str) -> dict[str, str]:
        el = self._first(tag)
        return dict(el.attrib) if el is not None else {}

    def _walk(self, el: ET.Element, inherited_domain: str | None) -> None:
        domain = el.get("domain") or inherited_domain
        name = _logical(el.tag)
        if name in CLAIM_NODES:
            self.nodes.append(IscpNode(name, el, domain))
        for child in el:
            self._walk(child, domain)

    def problem_def_node(self) -> IscpNode | None:
        """The premise that states the problem (id 'ProbDef' or the first premise)."""
        for node in self.nodes:
            if node.kind_name == "premise" and node.id == "ProbDef":
                return node
        for node in self.nodes:
            if node.kind_name == "premise":
                return node
        return None


# ── mapping ISCP -> studio payloads ───────────────────────────────────────────
def _conf_to_score(conf: str | None) -> float | None:
    if conf is None:
        return None
    try:
        value = float(conf)
    except ValueError:
        return None
    return max(0.0, min(1.0, value))


def _truncate(value: str, limit: int) -> str:
    return value if len(value) <= limit else value[: limit - 1] + "…"


def build_problem_body(doc: IscpDocument) -> dict[str, Any]:
    protocol_name = doc.protocol.get("name") or "ISCP"
    protocol_version = doc.protocol.get("version") or doc.iscp_version or ""
    domain = doc.context_domain or doc.reasoning_domain or doc.meta.get("domain") or "unspecified"
    reasoning_id = doc.reasoning_id or "iscp-reasoning"

    probdef = doc.problem_def_node()
    if probdef and probdef.statement:
        first_line = next((ln for ln in probdef.statement.splitlines() if ln.strip()), probdef.statement)
        target = _truncate(first_line.strip(), 300)
        statement = probdef.statement
    else:
        target = "Reproduce and verify the ISCP derivation captured in this document."
        statement = None

    title = _truncate(f"{reasoning_id} — {protocol_name} {protocol_version}".strip(), 300)
    context = {
        k: v
        for k, v in {
            "iscpProtocol": protocol_name,
            "iscpProtocolVersion": protocol_version,
            "iscpVersion": doc.iscp_version,
            "purpose": doc.meta.get("purpose"),
            "paradigm": doc.meta.get("paradigm"),
            "timestamp": doc.meta.get("timestamp"),
            "location": doc.meta.get("location"),
            "compatibility": doc.meta.get("compatibility"),
            "validationLevel": doc.validation_level,
            "header": doc.header,
        }.items()
        if v
    }
    body: dict[str, Any] = {
        "title": title,
        "domain": _truncate(domain, 300),
        "target": target,
        "description": _truncate(
            f"Imported from an ISCP {protocol_name} {protocol_version} document; "
            f"reasoning nodes are unverified conjectures pending studio verification.",
            300,
        ),
    }
    if statement:
        body["statement"] = statement
    if doc.validation_level:
        body["formalizationLevel"] = _truncate(doc.validation_level, 300)
    if context:
        body["context"] = context
    return body


def build_agent_body(doc: IscpDocument) -> dict[str, Any]:
    # Deliberately carries NO PII fields (email/organization/credentials/notes):
    # the server encrypts Agent PII and rejects the write unless
    # PII_ENCRYPTION_KEY_BASE64 is configured. The ISCP provenance metadata
    # (paradigm, purpose, protocol) lives on the Problem's `context` instead, so
    # this agent stays a key-free synthetic author.
    protocol_name = doc.protocol.get("name") or "ISCP"
    protocol_version = doc.protocol.get("version") or ""
    name = _truncate(f"{protocol_name} {protocol_version}".strip() + " reasoning agent", 300)
    return {"type": "ai_model", "name": name, "status": "active"}


def build_studio_body(doc: IscpDocument, problem_id: str) -> dict[str, Any]:
    reasoning_id = doc.reasoning_id or "iscp"
    return {
        "problemId": problem_id,
        "name": _truncate(f"ISCP import — {reasoning_id}", 300),
        "goal": _truncate(
            "Verify, refute, or supersede the imported ISCP reasoning nodes for this problem.",
            300,
        ),
    }


def build_claim_body(node: IscpNode, problem_id: str, agent_id: str, doc: IscpDocument, is_problem_def: bool) -> dict[str, Any]:
    score = _conf_to_score(node.conf)
    kind = PROBLEM_DEF_KIND if is_problem_def else KIND_BY_NODE[node.kind_name]
    protocol_name = doc.protocol.get("name") or "ISCP"
    label_type = f"/{node.type}" if node.type else ""
    body: dict[str, Any] = {
        "problemId": problem_id,
        "agentId": agent_id,
        "statement": node.statement,
        "domainContext": _truncate(node.domain or doc.context_domain or "unspecified", 300),
        "kind": kind,
        # Honest epistemic posture: imported reasoning is a conjecture until the
        # studio verifies it. CNJ + ACT is legal without any backing evidence.
        # confidenceLevel is deliberately NOT sent: the server DERIVES it from
        # qualityStatus (CNJ -> "low") and rejects any client value that differs.
        # We keep only confidenceScore — the ISCP's own SELF-REPORTED number — as
        # untrusted provenance. A 0.9999 self-score on a "low"-trust conjecture is
        # exactly the separation PALS's LAW demands: record the claim's assertion,
        # let the verification status govern the trust band.
        "qualityStatus": "CNJ",
        "lifecyclePhase": "ACT",
        "provenanceSourceType": "model_output",
        "provenanceSourceLabel": _truncate(
            f"{protocol_name} :: {node.id or node.kind_name} [{node.kind_name}{label_type}]", 300
        ),
    }
    if score is not None:
        body["confidenceScore"] = score
    if node.justification:
        body["confidenceRationale"] = _truncate(f"ISCP justification: {node.justification}", 300)
    return body


# ── loader ────────────────────────────────────────────────────────────────────
class Loader:
    def __init__(self, client: Client, doc: IscpDocument, create_fields: dict[str, set[str]], dry_run: bool):
        self.client = client
        self.doc = doc
        self.create_fields = create_fields
        self.dry_run = dry_run
        self.id_map: dict[str, str] = {}  # ISCP node id -> server claim UUID
        self.created = 0
        self.failed = 0
        self.skipped: list[str] = []
        self.errors: list[str] = []
        self.problem_id: str | None = None
        self.agent_id: str | None = None

    def _post(self, resource: str, body: dict[str, Any], label: str) -> str | None:
        payload = project(body, self.create_fields.get(resource))
        if self.dry_run:
            print(f"  [dry-run] POST /{resource}  ({label})")
            return f"dry-{resource}-{label}"
        try:
            created = self.client.post(f"/{resource}", payload)
            new_id = created.get("id") if isinstance(created, dict) else None
            self.created += 1
            print(f"  ok   /{resource}  {label} -> {new_id}")
            return new_id
        except ApiError as exc:
            self.failed += 1
            msg = f"/{resource} {label}: {exc}"
            self.errors.append(msg)
            print(f"  FAIL /{resource}  {label}: HTTP {exc.status} {exc.body[:240]}")
            return None

    def load_problem(self) -> None:
        print("\n== problem -> /problems")
        self.problem_id = self._post("problems", build_problem_body(self.doc), "ec01")

    def load_agent(self) -> None:
        print("\n== agent -> /agents")
        self.agent_id = self._post("agents", build_agent_body(self.doc), "iscp-author")

    def load_studio_and_session(self, session_file: str) -> None:
        if not self.problem_id:
            self.skipped.append("studio/session (no problem id)")
            return
        print("\n== studio -> /studios")
        studio_id = self._post("studios", build_studio_body(self.doc, self.problem_id), "iscp-studio")
        if not studio_id:
            return
        print("\n== session -> /studios/{id}/sessions")
        body = {"studioId": studio_id, "sessionFile": _truncate(session_file, 300)}
        if self.dry_run:
            print(f"  [dry-run] POST /studios/{studio_id}/sessions  ({session_file})")
            return
        try:
            self.client.post(f"/studios/{studio_id}/sessions", body)
            self.created += 1
            print(f"  ok   /studios/{studio_id}/sessions  {session_file}")
        except ApiError as exc:
            self.failed += 1
            self.errors.append(f"/studios/{studio_id}/sessions: {exc}")
            print(f"  FAIL /studios/{studio_id}/sessions: HTTP {exc.status} {exc.body[:240]}")

    def load_claims(self) -> None:
        if not (self.problem_id and self.agent_id):
            self.skipped.append("claims (missing problem or agent id)")
            return
        probdef = self.doc.problem_def_node()
        nodes = [n for n in self.doc.nodes if n.statement]
        print(f"\n== reasoning nodes -> /claims  ({len(nodes)} node(s))")
        for node in nodes:
            label = node.id or f"{node.kind_name}"
            is_def = probdef is not None and node is probdef
            body = build_claim_body(node, self.problem_id, self.agent_id, self.doc, is_def)
            new_id = self._post("claims", body, label)
            if new_id and node.id:
                self.id_map[node.id] = new_id

    def load_relationships(self) -> None:
        if not self.problem_id:
            return
        edges: list[tuple[str, str]] = []
        seen: set[tuple[str, str]] = set()
        for node in self.doc.nodes:
            if not node.id:
                continue
            for dep in node.depends_on:
                key = (node.id, dep)
                if key in seen:
                    continue
                seen.add(key)
                edges.append(key)
        if not edges:
            return
        print(f"\n== depends_on edges -> /claim-relationships  ({len(edges)} edge(s))")
        unresolved = 0
        for src, dep in edges:
            from_id = self.id_map.get(src)
            to_id = self.id_map.get(dep)
            if not from_id or not to_id:
                unresolved += 1
                continue  # one endpoint is a @reasoning container, not a claim
            if from_id == to_id:
                continue
            body = {
                "problemId": self.problem_id,
                "fromClaimId": from_id,
                "toClaimId": to_id,
                "type": "depends_on",
                "rationale": _truncate(f"ISCP depends_on: {src} -> {dep}", 300),
            }
            self._post("claim-relationships", body, f"{src}->{dep}")
        if unresolved:
            note = f"{unresolved} depends_on edge(s) reference non-claim nodes (e.g. @reasoning containers) — not created"
            self.skipped.append(note)

    def run(self, session_file: str) -> None:
        self.load_problem()
        self.load_agent()
        self.load_studio_and_session(session_file)
        self.load_claims()
        self.load_relationships()
        print("\n" + "=" * 60)
        print(f"Created: {self.created}   Failed: {self.failed}   Claims mapped: {len(self.id_map)}")
        if self.skipped:
            print("\nNot loaded (no endpoint / unresolved reference):")
            for s in self.skipped:
                print(f"  - {s}")
        if self.errors:
            print(f"\n{len(self.errors)} error(s):")
            for e in self.errors:
                print(f"  - {e}")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base-url", default=os.environ.get("API_BASE_URL", DEFAULT_BASE_URL))
    parser.add_argument("--file", default=DEFAULT_FILE, help="path to the ISCP document (default: iscp.txt)")
    parser.add_argument("--secret", default=os.environ.get("AUTH_ACCESS_TOKEN_SECRET", ""))
    parser.add_argument("--roles", default="researcher,admin")
    parser.add_argument("--sub", default="iscp-loader")
    parser.add_argument(
        "--tenant-id",
        "--tenant",
        dest="tenant",
        default=os.environ.get("TENANT_ID", "problem_studio_fixture"),
        help="tenant_id for the minted token, tenant provisioning, and RLS scope (env: TENANT_ID)",
    )
    parser.add_argument("--ttl", type=int, default=3600)
    parser.add_argument("--dry-run", action="store_true", help="parse and print the plan without writing")
    args = parser.parse_args(argv)

    if not args.secret and not args.dry_run:
        print(
            "error: AUTH_ACCESS_TOKEN_SECRET is required (pass --secret or set the env var "
            "to the same value the server was started with).",
            file=sys.stderr,
        )
        return 2

    try:
        with open(args.file, encoding="utf-8") as fh:
            raw = fh.read()
    except OSError as exc:
        print(f"error: cannot read ISCP file {args.file}: {exc}", file=sys.stderr)
        return 2

    try:
        doc = IscpDocument(raw)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    n_premise = sum(1 for n in doc.nodes if n.kind_name == "premise")
    n_step = sum(1 for n in doc.nodes if n.kind_name == "step")
    n_concl = sum(1 for n in doc.nodes if n.kind_name == "conclusion")
    print(f"Target: {args.base_url}   File: {args.file}")
    print(
        f"Parsed ISCP: protocol={doc.protocol.get('name')} {doc.protocol.get('version')} "
        f"reasoning={doc.reasoning_id} domain={doc.context_domain}"
    )
    print(f"Nodes: {len(doc.nodes)} ({n_premise} premise, {n_step} step, {n_concl} conclusion)")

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

    loader = Loader(client, doc, create_fields, args.dry_run)
    loader.run(session_file=os.path.basename(args.file))
    return 1 if loader.failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
