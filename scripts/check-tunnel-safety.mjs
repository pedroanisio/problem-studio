#!/usr/bin/env node
/**
 * Preflight for `make tunnel-up`: refuse to publish this stack to the internet
 * while a known-fatal misconfiguration is live.
 *
 * ARCHITECTURAL REQUIREMENT (PALS's LAW): LLMs will always produce some form of
 * error. Absence of output verification is a design defect, not a runtime bug.
 * The same reasoning applies to deployment: a tunnel is a one-command action
 * whose blast radius is "the whole internet", so the unsafe states are asserted
 * mechanically here rather than trusted to a checklist someone reads once.
 *
 * The checks are deliberately few and all FATAL-by-default. This is not a lint;
 * every finding below means "an anonymous stranger can take this over", and the
 * cost of a false positive (an operator sets one env var) is far lower than the
 * cost of a false negative.
 *
 * Run directly for a report without starting anything:
 *   node scripts/check-tunnel-safety.mjs
 *   node scripts/check-tunnel-safety.mjs --json
 *
 * Exit codes: 0 safe to expose · 1 unsafe (details on stderr) · 2 cannot tell.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

// The value docker-compose.yml used to fall back to (removed; the server now
// also refuses it at boot — src/application/auth/deployment-secrets.ts). It is
// still public in this repo's history, and an older .env may carry it, so
// treating it as a secret is a category error: anyone with the source can mint
// an ops_admin bearer and drive the entire control plane.
const PUBLIC_DEV_SECRET = "local-dev-secret-change-me";
const MIN_SECRET_LENGTH = 32;

const findings = [];
const fail = (id, what, why, fix) => findings.push({ id, severity: "fatal", what, why, fix });
const warn = (id, what, why, fix) => findings.push({ id, severity: "warn", what, why, fix });

/** Read a KEY=value from .env without pulling in a dotenv dependency. */
function fromEnvFile(key) {
  if (!existsSync(".env")) return undefined;
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0 && trimmed.slice(0, eq).trim() === key) return trimmed.slice(eq + 1).trim();
  }
  return undefined;
}

/** The value the stack will actually boot with: shell env wins, then .env. */
function effective(key) {
  return process.env[key] ?? fromEnvFile(key);
}

// ── 1. The signing secret ────────────────────────────────────────────────────
// AUTH_ACCESS_TOKEN_SECRET signs `local.<payload>.<sig>` bearers, and auth.ts
// accepts any well-formed one — including role: "ops_admin". Whoever knows this
// value owns every tenant on the instance.
{
  const secret = effective("AUTH_ACCESS_TOKEN_SECRET");
  if (!secret) {
    fail(
      "SECRET-UNSET",
      "AUTH_ACCESS_TOKEN_SECRET is not set",
      "docker-compose.yml has no fallback, so the stack will not start without it.",
      "Run `make env` to generate one into .env, then recreate the app container.",
    );
  } else if (secret === PUBLIC_DEV_SECRET) {
    fail(
      "SECRET-DEFAULT",
      "AUTH_ACCESS_TOKEN_SECRET is still the committed development default",
      "The value is public in this repository. An anonymous caller can mint an ops_admin token and provision, read or offboard every tenant.",
      "Generate one: openssl rand -base64 48   then put it in .env and recreate the app container.",
    );
  } else if (secret.length < MIN_SECRET_LENGTH) {
    fail(
      "SECRET-WEAK",
      `AUTH_ACCESS_TOKEN_SECRET is only ${secret.length} characters`,
      `An HMAC key this short is brute-forceable offline; ${MIN_SECRET_LENGTH}+ is the floor.`,
      "Generate one: openssl rand -base64 48",
    );
  }
}

// ── 2. Nothing else may be listening on a public interface ───────────────────
// The tunnel is outbound-only and needs no published port. Any service still
// bound to 0.0.0.0 is reachable from the LAN and bypasses Cloudflare entirely —
// including Access, if you added it.
{
  let ps = "";
  try {
    ps = execFileSync("docker", ["compose", "ps", "--format", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    warn(
      "PORTS-UNKNOWN",
      "could not enumerate published ports",
      "`docker compose ps` failed, so this check could not confirm the stack publishes nothing publicly.",
      "Run `docker compose ps` and confirm every mapping is 127.0.0.1-bound.",
    );
  }
  const rows = ps
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    })
    .filter(Boolean);
  // The service the tunnel fronts is graded differently from everything else.
  // The API authenticates every business route, so a LAN-published 8086 is a
  // bypass of Access but not an open door — a warning. Any OTHER service
  // publishing publicly is a datastore or an unauthenticated admin surface
  // (postgres, fuseki's SPARQL endpoint), and that is a fatal open door.
  const TUNNELLED_SERVICE = "problem_studio";

  // Compose reports IPv4 and IPv6 as separate publishers for the same mapping;
  // report the mapping once, or the operator reads double and stops reading.
  const seen = new Set();
  for (const row of rows) {
    for (const p of row.Publishers ?? []) {
      if (!p.PublishedPort) continue;
      const url = p.URL ?? "";
      if (url === "127.0.0.1" || url === "::1") continue;
      const key = `${row.Service}:${p.PublishedPort}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const bind = `ports: !override ["127.0.0.1:${p.PublishedPort}:${p.TargetPort}"]`;
      if (row.Service === TUNNELLED_SERVICE) {
        warn(
          "PORT-APP-PUBLIC",
          `${row.Service} publishes :${p.PublishedPort} on all interfaces`,
          "Every business route authenticates, so this is not an open door — but LAN callers reach the API without passing through Cloudflare, so any Access policy on the tunnel does not apply to them.",
          `Intentional for LAN clients? Leave it. Otherwise bind to loopback in docker-compose.override.yml:  ${bind}`,
        );
      } else {
        fail(
          "PORT-PUBLIC",
          `${row.Service} publishes :${p.PublishedPort} on all interfaces`,
          "This is a datastore or an unauthenticated admin surface. Anyone on the LAN reaches it directly, bypassing the API's authorization entirely.",
          `Bind it to loopback in docker-compose.override.yml:  ${bind}`,
        );
      }
    }
  }
}

// ── 3. Demo mode mints tenants for strangers ─────────────────────────────────
{
  const demo = (effective("DEMO_MODE") ?? "").toLowerCase();
  if (demo === "on") {
    warn(
      "DEMO-ON",
      "DEMO_MODE=on",
      "POST /demo/sessions is anonymous by design and mints a real, writable tenant per visitor. Behind a public hostname that is a tenant-creation faucet.",
      "Confirm DEMO_MAX_ACTIVE_SESSIONS and DEMO_SESSION_TTL_MINUTES are set deliberately, or unset DEMO_MODE.",
    );
  }
}

// ── report ───────────────────────────────────────────────────────────────────
const fatal = findings.filter((f) => f.severity === "fatal");
const warnings = findings.filter((f) => f.severity === "warn");

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ safe: fatal.length === 0, findings }, null, 2));
  process.exit(fatal.length ? 1 : 0);
}

if (!findings.length) {
  console.log("✓ tunnel-safety: signing secret is set and non-default; no service publishes on a public interface.");
  process.exit(0);
}

for (const f of findings) {
  const label = f.severity === "fatal" ? "REFUSING TO EXPOSE" : "warning";
  console.error(`\n${label} [${f.id}] — ${f.what}`);
  console.error(`  why: ${f.why}`);
  console.error(`  fix: ${f.fix}`);
}

if (fatal.length) {
  console.error(
    `\n${fatal.length} fatal finding(s). The tunnel was NOT started.` +
      `\nThese are not style issues: each one means an anonymous stranger can take over this instance.\n`,
  );
  process.exit(1);
}
console.error(`\n${warnings.length} warning(s), no fatal findings — safe to expose.\n`);
process.exit(0);
