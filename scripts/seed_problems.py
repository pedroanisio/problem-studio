#!/usr/bin/env python3
"""Seed a running Problem Studio API with a diverse set of FRAME problems.

ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
error. A seed corpus is curated, untrusted data. This runner does NOT validate
problem shape client-side; it relies on the server's Zod request schema and
frame_core domain laws (the verification layer) and reports every per-row
rejection — including the RFC 9457 / `ER:*` envelope — verbatim instead of
swallowing it. It never aborts the whole run on a single bad row.

Relationship to create_problem.py
---------------------------------
This is a thin batch driver over the same auth + HTTP primitives as the
single-shot CLI (`scripts/create_problem.py`), imported directly so there is one
source of truth for token minting, tenant provisioning, and error rendering. Use
`create_problem.py` for one problem; use this for the whole corpus.

Idempotent re-runs
------------------
`/problems` has NO server-side dedup gate (unlike `/claims` and `/facts`, which
hash their `statement`). To make re-running the seeder safe, each problem is sent
with a STABLE `Idempotency-Key` derived from a SHA-256 of its title. The server's
idempotency middleware then replays the original create instead of inserting a
duplicate. Change a seed's title to force a fresh row.

Base URL
--------
The default target is the bundled Docker stack, which publishes the container's
:8080 on HOST port 8086 (`docker-compose.yml`) — hence
``DEFAULT_BASE_URL = "http://localhost:8086"``. The local dev server
(``npm run dev``, `src/generated/server.ts`) listens on :8080 instead; point at
it with ``--base-url http://localhost:8080`` or ``API_BASE_URL``.

Exit codes
----------
``0`` success · ``1`` server/HTTP error (including any failed seed row) ·
``2`` bad CLI input. Input errors raise `CliInputError` (from create_problem.py)
rather than ``SystemExit(message)``, which exits 1 and would be
indistinguishable from a server failure. Enforced by
`test/scripts/python-cli-contract.test.ts`.

Usage
-----
    # Docker stack (default base URL — host port 8086)
    AUTH_ACCESS_TOKEN_SECRET=<server secret> python scripts/seed_problems.py \
        [--seeds scripts/seeds/problems.json] \
        [--tenant-id problem_studio_seed] [--ensure-tenant] \
        [--api-key <key>] [--dry-run] [--quiet]

    # against the local dev server instead (npm run dev serves :8080)
    AUTH_ACCESS_TOKEN_SECRET=dev-secret python scripts/seed_problems.py \
        --base-url http://localhost:8080 --ensure-tenant

Stdlib only — no third-party dependencies.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from typing import Any

# Single source of truth for auth + transport. `create_problem` lives next to
# this file; running `python scripts/seed_problems.py` puts scripts/ on sys.path.
from create_problem import (
    EXIT_BAD_INPUT,
    EXIT_OK,
    EXIT_SERVER_ERROR,
    ApiError,
    CliInputError,
    Client,
    clean_body,
    format_problem_error,
    mint_local_token,
    provision_tenant,
)

# Same rationale as create_problem.DEFAULT_BASE_URL: the documented deployment is
# the Docker stack, published on HOST port 8086 (docker-compose.yml). `npm run
# dev` serves :8080 — pass --base-url (or API_BASE_URL) for that.
DEFAULT_BASE_URL = "http://localhost:8086"
DEFAULT_SEEDS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seeds", "problems.json")


def load_seeds(path: str) -> list[dict[str, Any]]:
    """Read the seed file. Accepts a bare array or a `{ "problems": [...] }` wrapper.

    Raises CliInputError (exit 2) for every malformed-input case: the file is
    unreadable, is not JSON, has the wrong top-level shape, is empty, or holds a
    non-object row.
    """
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except OSError as exc:
        raise CliInputError(f"cannot read seeds {path!r}: {exc}") from None
    except json.JSONDecodeError as exc:
        raise CliInputError(f"seeds {path!r} is not valid JSON: {exc}") from None

    if isinstance(data, dict):
        problems = data.get("problems")
    elif isinstance(data, list):
        problems = data
    else:
        raise CliInputError("seeds must be a JSON array or an object with a 'problems' array")

    if not isinstance(problems, list) or not problems:
        raise CliInputError("seeds contain no problems")
    for i, row in enumerate(problems):
        if not isinstance(row, dict):
            raise CliInputError(f"problems[{i}] is not an object")
    return problems


def seed_key(title: str) -> str:
    """Stable Idempotency-Key for a seed, so re-runs replay rather than duplicate."""
    return "seed-problem-" + hashlib.sha256(title.encode("utf-8")).hexdigest()[:24]


def to_body(row: dict[str, Any]) -> dict[str, Any]:
    """Drop bookkeeping/blank keys; the server is strict() and assigns identity.

    Shares `clean_body` with create_problem.py so a seed file and a hand-authored
    scaffold are normalized identically before the wire.
    """
    return clean_body(row)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="seed_problems.py",
        description="Seed a Problem Studio API with a diverse set of FRAME problems.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--base-url",
        default=os.environ.get("API_BASE_URL", DEFAULT_BASE_URL),
        help=(
            f"API base URL (env: API_BASE_URL, default: {DEFAULT_BASE_URL} — the Docker stack's "
            "published host port). For `npm run dev` use http://localhost:8080."
        ),
    )
    parser.add_argument("--seeds", default=DEFAULT_SEEDS, help=f"Seed JSON file (default: {DEFAULT_SEEDS}).")
    parser.add_argument("--secret", default=os.environ.get("AUTH_ACCESS_TOKEN_SECRET", ""))
    parser.add_argument("--api-key", default=os.environ.get("API_KEY"), help="Use x-api-key instead of a local bearer.")
    parser.add_argument("--roles", default="researcher")
    parser.add_argument("--sub", default="cli-seed-problems")
    parser.add_argument("--tenant-id", default="problem_studio_seed")
    parser.add_argument("--ttl", type=int, default=3600)
    parser.add_argument("--ensure-tenant", action="store_true", help="Provision the tenant first (bearer mode only).")
    parser.add_argument("--dry-run", action="store_true", help="List the problems that would be created and exit.")
    parser.add_argument("--quiet", action="store_true", help="Print only the summary line.")
    return parser


def run(argv: list[str]) -> int:
    """Execute the seeder. Raises CliInputError for any bad-input path."""
    args = build_parser().parse_args(argv)
    problems = load_seeds(args.seeds)

    if args.dry_run:
        print(f"DRY RUN — {len(problems)} problem(s) from {args.seeds}:")
        for row in problems:
            print(f"  - [{row.get('domain', '?')}] {row.get('title', '(untitled)')}")
        return EXIT_OK

    if args.api_key:
        client = Client(args.base_url, api_key=args.api_key)
    else:
        if not args.secret:
            raise CliInputError(
                "no credential. Set AUTH_ACCESS_TOKEN_SECRET (or --secret), or pass --api-key."
            )
        if args.ensure_tenant:
            try:
                state = provision_tenant(args.base_url, args.secret, args.tenant_id, args.sub, args.ttl)
                if not args.quiet:
                    print(f"tenant {args.tenant_id!r}: {state}")
            except ApiError as exc:
                print(f"error provisioning tenant:\n{format_problem_error(exc.status, exc.body)}", file=sys.stderr)
                return EXIT_SERVER_ERROR
        roles = [r.strip() for r in args.roles.split(",") if r.strip()]
        token = mint_local_token(args.secret, roles, args.sub, args.tenant_id, args.ttl)
        client = Client(args.base_url, token=token)

    created = 0
    failed = 0
    for row in problems:
        title = row.get("title", "(untitled)")
        headers = {"idempotency-key": seed_key(str(title))}
        try:
            result = client.post("/problems", to_body(row), headers)
            problem_id = result.get("id") if isinstance(result, dict) else None
            created += 1
            if not args.quiet:
                print(f"  ok   [{row.get('domain', '?')}] {title} -> {problem_id}")
        except ApiError as exc:
            failed += 1
            if not args.quiet:
                print(f"  FAIL [{row.get('domain', '?')}] {title}", file=sys.stderr)
                print("       " + format_problem_error(exc.status, exc.body).replace("\n", "\n       "), file=sys.stderr)

    print(f"seeded {created}/{len(problems)} problem(s); {failed} failed")
    return EXIT_OK if failed == 0 else EXIT_SERVER_ERROR


def main(argv: list[str]) -> int:
    """Exit-code boundary: 0 success, 1 server/HTTP error, 2 bad CLI input."""
    try:
        return run(argv)
    except CliInputError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_BAD_INPUT


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
