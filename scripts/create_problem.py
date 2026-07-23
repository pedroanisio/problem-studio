#!/usr/bin/env python3
"""Create a FRAME problem in a running Problem Studio API from the CLI.

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
error. A problem definition is frequently LLM-authored, untrusted data. This
CLI does NOT re-implement the server's domain laws client-side; it relies on
the server's Zod request schema and frame_core domain rules (the verification
layer) to reject malformed input, and surfaces every rejection — including the
RFC 9457 / `ER:*` agent-actionable error envelope — verbatim instead of
swallowing it. The only client-side checks here are required-field presence and
JSON well-formedness, both pure UX guards, not a substitute for server
verification.

What it does
------------
POSTs one problem to the uniform frame_core CRUD surface (`POST /problems`,
`src/application/crud`). The create handler ALWAYS mints a fresh server UUID and
the request schema is `strict()`, so no client-supplied `id` is sent. On success
the server-assigned row (with its `id`) is printed.

Problem create fields (from `src/application/crud/entities.ts`, the `Problem`
entity). Required: `title`, `domain`, `target`. Optional scalars: `statement`,
`description`, `formalizationLevel`, `parameterRange`, `maxDepth` (int >= 0),
`problemVerdict` (one of V:SOL/V:RUV/V:IMP/V:ENC/V:OPN/V:UNA), `verdictConfidence`
(0..1), `verdictBasis`. Optional JSON objects: `context`, `assumptions`, `rules`,
`constants`, `interpretations`, `model`.

Auth
----
Every CRUD write runs the production middleware chain
(authenticate -> rate-limit -> attach-tenant -> idempotency -> validate -> RBAC
-> persist), regardless of profile. Two credential modes are supported:

  * Local HMAC bearer (default). A token of the form
    ``local.<base64url(payload)>.<hex hmac-sha256>`` is minted here, signed with
    the ``AUTH_ACCESS_TOKEN_SECRET`` the server was started with. The payload
    carries `sub`, `tenant_id`, and `roles` (default `researcher`, which RBAC
    requires for `CreateProblem`). The credential MUST carry a tenant the server
    has provisioned and marked active — `attachTenant` reads `tenant_id` from the
    token, and `withRequestTenant` rejects an unprovisioned/inactive tenant. Use
    ``--ensure-tenant`` to provision it first via the ops-admin `/admin/tenants`
    route.

  * API key (``--api-key``). Sent as ``x-api-key``. The key must already exist in
    the ``api_keys`` table (the server stores only its SHA-256 hash). With a valid
    key the membership check is skipped and the role defaults to `researcher`,
    but the key's tenant must still be active.

Base URL
--------
The default target is the bundled Docker stack, which publishes the container's
:8080 on HOST port 8086 (`docker-compose.yml`) — hence
``DEFAULT_BASE_URL = "http://localhost:8086"``. The local dev server
(``npm run dev``, `src/generated/server.ts`) listens on :8080 instead; point at
it with ``--base-url http://localhost:8080`` or ``API_BASE_URL``.

Exit codes
----------
``0`` success · ``1`` server/HTTP error · ``2`` bad CLI input. The distinction
matters to callers (a retry helps a server error, never a usage error), so every
input error raises `CliInputError` rather than ``SystemExit(message)`` — the
latter exits with status 1. Enforced by
`test/scripts/python-cli-contract.test.ts`.

Examples
--------
    # Docker stack (default base URL — host port 8086)
    docker compose up -d
    SECRET=$(docker exec problem-studio-problem_studio-1 printenv AUTH_ACCESS_TOKEN_SECRET)

    # minimal create (provisioning the tenant first)
    AUTH_ACCESS_TOKEN_SECRET="$SECRET" python scripts/create_problem.py \
        --ensure-tenant \
        --title "Irrationality of zeta(5)" \
        --domain "analytic number theory" \
        --target "Decide whether zeta(5) is irrational"

    # richer create with JSON fields and an explicit verdict
    AUTH_ACCESS_TOKEN_SECRET="$SECRET" python scripts/create_problem.py \
        --title "Ramsey R(4,n)" --domain combinatorics \
        --target "Tighten bounds on R(4,n)" \
        --statement "Establish the growth order of R(4,n)" \
        --max-depth 6 --verdict V:OPN --verdict-confidence 0.0 \
        --assumptions '{"graphTheory": "finite simple graphs"}' \
        --context @./context.json

    # against the local dev server instead (npm run dev serves :8080)
    AUTH_ACCESS_TOKEN_SECRET=dev-secret npm run dev
    AUTH_ACCESS_TOKEN_SECRET=dev-secret python scripts/create_problem.py \
        --base-url http://localhost:8080 --ensure-tenant \
        --title T --domain D --target G

    # take the whole body from a file, override the title from the flag
    python scripts/create_problem.py --from-json ./problem.json --title "Override"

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
from typing import Any

# The documented deployment is the bundled Docker stack, which publishes the
# container's :8080 on HOST port 8086 (docker-compose.yml). The default therefore
# points at 8086. `npm run dev` serves on :8080 instead — pass
# `--base-url http://localhost:8080` (or `API_BASE_URL`) when targeting it.
DEFAULT_BASE_URL = "http://localhost:8086"

# Process exit-code contract, mirrored in scripts/README.md and enforced by
# test/scripts/python-cli-contract.test.ts. Bad CLI input MUST stay
# distinguishable from a server failure, so every usage error exits 2 — note
# that `raise SystemExit("message")` exits 1 and therefore must NOT be used for
# input errors (raise CliInputError instead).
EXIT_OK = 0
EXIT_SERVER_ERROR = 1
EXIT_BAD_INPUT = 2

# Allowed values for the optional `problemVerdict` enum
# (src/generated/db/schema.ts: pgEnum("problem_verdict", [...])).
PROBLEM_VERDICTS = ("V:SOL", "V:RUV", "V:IMP", "V:ENC", "V:OPN", "V:UNA")

# Scalar create fields: CLI dest -> request body key (camelCase).
SCALAR_FIELDS: dict[str, str] = {
    "title": "title",
    "domain": "domain",
    "target": "target",
    "statement": "statement",
    "description": "description",
    "formalization_level": "formalizationLevel",
    "parameter_range": "parameterRange",
    "verdict_basis": "verdictBasis",
}

# JSON-object create fields: CLI dest -> request body key. Each accepts inline
# JSON or `@path/to/file.json`.
JSON_FIELDS: dict[str, str] = {
    "context": "context",
    "assumptions": "assumptions",
    "rules": "rules",
    "constants": "constants",
    "interpretations": "interpretations",
    "model": "model",
}

REQUIRED_FIELDS = ("title", "domain", "target")

# Hand-authoring templates live next to this file. A "blank" scaffold plus a few
# shape-specific starting points (conjecture, decision-problem, optimization).
TEMPLATES_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "templates")


class ApiError(Exception):
    """A non-2xx HTTP response. Carries the raw problem+json body."""

    def __init__(self, status: int, body: str):
        super().__init__(f"HTTP {status}")
        self.status = status
        self.body = body


class CliInputError(Exception):
    """Invalid CLI input: a bad flag value, or an unreadable/malformed file.

    Raised instead of `SystemExit(message)` — which exits with status 1 and
    would be indistinguishable from a server/HTTP failure. `main()` catches this
    and returns EXIT_BAD_INPUT (2), honoring the documented exit-code contract.
    The message must NOT carry an `error: ` prefix; the handler adds it.
    """


# ── auth ────────────────────────────────────────────────────────────────────
def mint_local_token(secret: str, roles: list[str], sub: str, tenant: str, ttl: int) -> str:
    """Build a `local.<payload>.<sig>` bearer the server's auth.ts accepts."""
    now = int(time.time())
    payload = {
        "sub": sub,
        "tenant_id": tenant,
        "role": roles[0] if roles else "",
        "roles": roles,
        "iat": now,
        "exp": now + ttl,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    seg = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
    signing_input = f"local.{seg}"
    sig = hmac.new(secret.encode("utf-8"), signing_input.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{signing_input}.{sig}"


# ── http ────────────────────────────────────────────────────────────────────
class Client:
    """Minimal JSON client that honors the per-principal 429/Retry-After backstop."""

    def __init__(
        self,
        base_url: str,
        token: str | None = None,
        api_key: str | None = None,
        max_retries: int = 4,
    ):
        if not token and not api_key:
            raise ValueError("Client requires either a bearer token or an api key")
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.api_key = api_key
        self.max_retries = max_retries

    def _request(
        self,
        method: str,
        path: str,
        body: Any | None = None,
        headers: dict[str, str] | None = None,
    ) -> Any:
        url = self.base_url + path
        data = json.dumps(body).encode("utf-8") if body is not None else None
        for attempt in range(self.max_retries + 1):
            req = urllib.request.Request(url, data=data, method=method)
            if self.token:
                req.add_header("authorization", f"Bearer {self.token}")
            if self.api_key:
                req.add_header("x-api-key", self.api_key)
            if data is not None:
                req.add_header("content-type", "application/json")
            for key, value in (headers or {}).items():
                req.add_header(key, value)
            try:
                with urllib.request.urlopen(req) as resp:
                    text = resp.read().decode("utf-8")
                    return json.loads(text) if text else None
            except urllib.error.HTTPError as exc:
                if exc.code == 429 and attempt < self.max_retries:
                    retry_after = exc.headers.get("Retry-After") if exc.headers else None
                    try:
                        delay = float(retry_after) if retry_after else 1.0
                    except ValueError:
                        delay = 1.0
                    time.sleep(min(delay, 5.0))
                    continue
                raise ApiError(exc.code, exc.read().decode("utf-8", "replace")) from None
            except urllib.error.URLError as exc:
                raise ApiError(0, f"connection failed: {exc.reason}") from None
        raise ApiError(429, "rate limit: exhausted retries")  # unreachable in practice

    def post(self, path: str, body: Any, headers: dict[str, str] | None = None) -> Any:
        return self._request("POST", path, body, headers)


def provision_tenant(base_url: str, secret: str, tenant: str, owner_user_id: str, ttl: int) -> str:
    """Ensure the target tenant exists and is active before the problem write.

    Uses an ops-admin local bearer against `/admin/tenants`. A 409 means the
    tenant already exists, which is success for our purposes.
    """
    ops_token = mint_local_token(secret, ["ops_admin", "admin"], f"{owner_user_id}-ops", "ops-tenant", ttl)
    admin = Client(base_url, token=ops_token)
    try:
        admin.post(
            "/admin/tenants",
            {
                "id": tenant,
                "name": f"Problem Studio tenant {tenant}",
                "plan": "cli",
                "ownerUserId": owner_user_id,
            },
        )
        return "created"
    except ApiError as exc:
        if exc.status == 409:
            return "exists"
        raise


# ── templates (hand-authoring) ────────────────────────────────────────────────
def available_templates() -> dict[str, str]:
    """Map template name -> its `_about` blurb, scanning scripts/templates/*.json."""
    out: dict[str, str] = {}
    if not os.path.isdir(TEMPLATES_DIR):
        return out
    for filename in sorted(os.listdir(TEMPLATES_DIR)):
        if not filename.endswith(".json"):
            continue
        name = filename[:-len(".json")]
        try:
            with open(os.path.join(TEMPLATES_DIR, filename), encoding="utf-8") as handle:
                doc = json.load(handle)
            about = doc.get("_about") or doc.get("_template") or ""
        except (OSError, json.JSONDecodeError):
            about = "(unreadable)"
        out[name] = about
    return out


def load_template(name: str) -> dict[str, Any]:
    """Read one template document by name.

    Raises CliInputError (exit 2) naming the available templates when the name
    is unknown or the file is unreadable.
    """
    path = os.path.join(TEMPLATES_DIR, name + ".json")
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError:
        names = ", ".join(available_templates()) or "(none found)"
        raise CliInputError(f"unknown template {name!r}. Available: {names}") from None
    except (OSError, json.JSONDecodeError) as exc:
        raise CliInputError(f"cannot read template {name!r}: {exc}") from None


# ── body assembly ─────────────────────────────────────────────────────────────
def is_blank(value: Any) -> bool:
    """A scaffold value the author left unfilled (and the schema would reject)."""
    return value is None or value == "" or value == {} or value == []


def clean_body(body: dict[str, Any]) -> dict[str, Any]:
    """Strip documentation keys and unfilled scaffold values before the wire.

    The create schema is `strict()` and every optional text field is
    `z.string().min(1)`, so `_help`/`_about` keys and empty placeholders would be
    rejected. `id` is dropped because the server assigns identity. This makes a
    half-filled scaffold submittable: unfilled optionals simply fall away, and an
    unfilled REQUIRED field falls away too — then surfaces as a clear
    missing-field error rather than an opaque server 422.
    """
    return {k: v for k, v in body.items() if not k.startswith("_") and k != "id" and not is_blank(v)}


def parse_json_arg(name: str, value: str) -> Any:
    """Parse an inline-JSON or `@file` argument into a Python object.

    Raises CliInputError (exit 2) on an unreadable file or malformed JSON —
    both are user input errors, not server failures.
    """
    text = value
    if value.startswith("@"):
        path = value[1:]
        try:
            with open(path, encoding="utf-8") as handle:
                text = handle.read()
        except OSError as exc:
            raise CliInputError(f"--{name}: cannot read file {path!r}: {exc}") from None
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise CliInputError(f"--{name}: invalid JSON: {exc}") from None


def build_body(args: argparse.Namespace) -> dict[str, Any]:
    """Assemble the create body. `--from-json` is the base; flags override it."""
    body: dict[str, Any] = {}

    if args.from_json:
        loaded = parse_json_arg("from-json", args.from_json)
        if not isinstance(loaded, dict):
            raise CliInputError("--from-json must contain a JSON object")
        # The server is strict() and assigns identity; never forward a client id.
        body = {k: v for k, v in loaded.items() if k != "id"}

    for dest, key in SCALAR_FIELDS.items():
        value = getattr(args, dest)
        if value is not None:
            body[key] = value

    if args.max_depth is not None:
        body["maxDepth"] = args.max_depth
    if args.verdict is not None:
        body["problemVerdict"] = args.verdict
    if args.verdict_confidence is not None:
        body["verdictConfidence"] = args.verdict_confidence

    for dest, key in JSON_FIELDS.items():
        value = getattr(args, dest)
        if value is not None:
            body[key] = parse_json_arg(dest.replace("_", "-"), value)

    return clean_body(body)


def format_problem_error(status: int, raw_body: str) -> str:
    """Render the RFC 9457 / ER:* envelope into an actionable, readable message."""
    try:
        envelope = json.loads(raw_body)
    except json.JSONDecodeError:
        return f"HTTP {status}: {raw_body.strip() or '(empty body)'}"
    if not isinstance(envelope, dict):
        return f"HTTP {status}: {raw_body.strip()}"

    lines = [f"HTTP {status} — {envelope.get('title', 'error')}"]
    if envelope.get("detail"):
        lines.append(f"  detail: {envelope['detail']}")
    for violation in envelope.get("violations", []) or []:
        if isinstance(violation, dict):
            path = violation.get("path", "?")
            rule = violation.get("rule", "")
            expected = violation.get("expected")
            suffix = f" (expected {expected})" if expected is not None else ""
            lines.append(f"  violation {path}: {rule}{suffix}")
    remediation = envelope.get("remediation")
    if isinstance(remediation, dict):
        lines.append(f"  remediation: {json.dumps(remediation)}")
    instance = envelope.get("instance")
    if instance:
        lines.append(f"  request id: {instance}")
    return "\n".join(lines)


# ── cli ────────────────────────────────────────────────────────────────────
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="create_problem.py",
        description="Create a FRAME problem in a running Problem Studio API.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )

    conn = parser.add_argument_group("connection & auth")
    conn.add_argument(
        "--base-url",
        default=os.environ.get("API_BASE_URL", DEFAULT_BASE_URL),
        help=(
            f"API base URL (env: API_BASE_URL, default: {DEFAULT_BASE_URL} — the Docker stack's "
            "published host port). For `npm run dev` use http://localhost:8080."
        ),
    )
    conn.add_argument(
        "--secret",
        default=os.environ.get("AUTH_ACCESS_TOKEN_SECRET", ""),
        help="AUTH_ACCESS_TOKEN_SECRET the server was started with (local bearer mode).",
    )
    conn.add_argument(
        "--api-key",
        default=os.environ.get("API_KEY"),
        help="Use an x-api-key credential instead of minting a local bearer.",
    )
    conn.add_argument("--roles", default="researcher", help="Comma-separated roles for the bearer (default: researcher).")
    conn.add_argument("--sub", default="cli-create-problem", help="Subject/user id stamped into the bearer.")
    conn.add_argument("--tenant-id", default="problem_studio_cli", help="Tenant the credential acts within.")
    conn.add_argument("--ttl", type=int, default=3600, help="Bearer lifetime in seconds (default: 3600).")
    conn.add_argument(
        "--ensure-tenant",
        action="store_true",
        help="Provision the tenant via /admin/tenants (ops-admin) before writing. Bearer mode only.",
    )
    conn.add_argument(
        "--idempotency-key",
        help="Idempotency-Key header so a retried create is deduplicated by the server.",
    )

    authoring = parser.add_argument_group("hand-authoring")
    authoring.add_argument(
        "--scaffold",
        action="store_true",
        help="Emit an editable problem skeleton (see --template) and exit. Fill it in, then submit with --from-json @file.",
    )
    authoring.add_argument("--template", default="blank", help="Template name for --scaffold (default: blank).")
    authoring.add_argument("--list-templates", action="store_true", help="List available templates and exit.")
    authoring.add_argument("-o", "--out", help="Write the scaffold to this file instead of stdout.")

    fields = parser.add_argument_group("problem fields")
    fields.add_argument("--from-json", help="Base create body as inline JSON or @file.json. Flags override its keys.")
    fields.add_argument("--title", help="Problem title (required unless supplied via --from-json).")
    fields.add_argument("--domain", help="Problem domain (required unless supplied via --from-json).")
    fields.add_argument("--target", help="What the problem aims to decide/establish (required unless via --from-json).")
    fields.add_argument("--statement")
    fields.add_argument("--description")
    fields.add_argument("--formalization-level", dest="formalization_level")
    fields.add_argument("--parameter-range", dest="parameter_range")
    fields.add_argument("--verdict-basis", dest="verdict_basis")
    fields.add_argument("--max-depth", dest="max_depth", type=int, help="Non-negative integer.")
    fields.add_argument("--verdict", choices=PROBLEM_VERDICTS, help="problemVerdict enum value.")
    fields.add_argument(
        "--verdict-confidence",
        dest="verdict_confidence",
        type=float,
        help="Float in [0, 1]. Note: the server law requires 1.0 when verdict is V:SOL.",
    )
    for dest in JSON_FIELDS:
        fields.add_argument(f"--{dest}", help=f"JSON object for `{JSON_FIELDS[dest]}` (inline JSON or @file.json).")

    out = parser.add_argument_group("output")
    out.add_argument("--dry-run", action="store_true", help="Print the assembled body and exit without writing.")
    out.add_argument("--quiet", action="store_true", help="On success print only the new problem id.")
    return parser


def run(argv: list[str]) -> int:
    """Execute the CLI. Raises CliInputError for any bad-input path."""
    args = build_parser().parse_args(argv)

    # Authoring helpers short-circuit before any network or credential work.
    if args.list_templates:
        templates = available_templates()
        if not templates:
            print(f"no templates found in {TEMPLATES_DIR}")
            return EXIT_OK
        print("Available templates (use: --scaffold --template <name>):")
        for name, about in templates.items():
            print(f"  {name:18} {about}")
        return EXIT_OK

    if args.scaffold:
        doc = load_template(args.template)
        text = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"
        if args.out:
            with open(args.out, "w", encoding="utf-8") as handle:
                handle.write(text)
            print(f"wrote {args.template!r} scaffold to {args.out}")
            print(f"edit it, then: python {os.path.relpath(__file__)} --from-json @{args.out} --ensure-tenant")
        else:
            sys.stdout.write(text)
        return EXIT_OK

    body = build_body(args)

    missing = [f for f in REQUIRED_FIELDS if not body.get(f)]
    if missing:
        raise CliInputError(
            f"missing required field(s): {', '.join(missing)}\n"
            "       supply via flags (--title/--domain/--target) or --from-json."
        )

    if args.dry_run:
        print("DRY RUN — would POST /problems with body:")
        print(json.dumps(body, indent=2, ensure_ascii=False))
        return EXIT_OK

    roles = [r.strip() for r in args.roles.split(",") if r.strip()]

    if args.api_key:
        client = Client(args.base_url, api_key=args.api_key)
    else:
        if not args.secret:
            raise CliInputError(
                "no credential. Set AUTH_ACCESS_TOKEN_SECRET (or --secret) for bearer "
                "mode, or pass --api-key."
            )
        if args.ensure_tenant:
            try:
                state = provision_tenant(args.base_url, args.secret, args.tenant_id, args.sub, args.ttl)
                if not args.quiet:
                    print(f"tenant {args.tenant_id!r}: {state}")
            except ApiError as exc:
                print(f"error provisioning tenant:\n{format_problem_error(exc.status, exc.body)}", file=sys.stderr)
                return EXIT_SERVER_ERROR
        token = mint_local_token(args.secret, roles, args.sub, args.tenant_id, args.ttl)
        client = Client(args.base_url, token=token)

    headers = {"idempotency-key": args.idempotency_key} if args.idempotency_key else None

    try:
        created = client.post("/problems", body, headers)
    except ApiError as exc:
        print(format_problem_error(exc.status, exc.body), file=sys.stderr)
        return EXIT_SERVER_ERROR

    problem_id = created.get("id") if isinstance(created, dict) else None
    if args.quiet:
        print(problem_id or "")
    else:
        print(f"created problem {problem_id}")
        print(json.dumps(created, indent=2, ensure_ascii=False))
    return EXIT_OK


def main(argv: list[str]) -> int:
    """Exit-code boundary: 0 success, 1 server/HTTP error, 2 bad CLI input."""
    try:
        return run(argv)
    except CliInputError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_BAD_INPUT


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
