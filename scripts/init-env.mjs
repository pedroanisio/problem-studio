#!/usr/bin/env node
/**
 * Create or complete the local `.env` with freshly generated secrets.
 * Run by `make env` (and therefore by `make docker-up`).
 *
 * docker-compose.yml no longer carries fallback values for the token-signing
 * secret or the PII key: a committed default is public, and the server refuses
 * to boot with one (src/application/auth/deployment-secrets.ts). This script is
 * what makes that refusal cost one command instead of a manual step.
 *
 * Contract — idempotent and conservative:
 *   • `.env` absent        → created from `.env.example`.
 *   • a secret is set      → left exactly as is, unless it is a value this
 *                            repository once published as a default.
 *   • a secret is missing, empty, or published → replaced with a random value.
 *   • the PII key is (re)generated → the former published default is appended
 *     to PII_ENCRYPTION_PREVIOUS_KEYS_BASE64 (decrypt-only), because every stack
 *     that ran before this change wrote Agent PII under it, and dropping it
 *     would make that PII unreadable. Decrypting with a public key adds no
 *     exposure — see PUBLIC_PII_KEYS in deployment-secrets.ts.
 *
 * Never prints a secret value. Exit 0 on success, 1 on any I/O failure.
 *
 *   node scripts/init-env.mjs [--file <path>] [--example <path>]
 */

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Mirrors PUBLIC_AUTH_SECRETS / PUBLIC_PII_KEYS in
// src/application/auth/deployment-secrets.ts; a test asserts they agree.
export const PUBLIC_AUTH_SECRETS = ["local-dev-secret-change-me"];
export const PUBLIC_PII_KEYS = ["cHJvYmxlbS1zdHVkaW8tbG9jYWwtZGV2LXBpaS0zMkI="];

const AUTH = "AUTH_ACCESS_TOKEN_SECRET";
const PII = "PII_ENCRYPTION_KEY_BASE64";
const PII_PREVIOUS = "PII_ENCRYPTION_PREVIOUS_KEYS_BASE64";

/** Parse a dotenv line's value the way docker compose does for unquoted values. */
function lineValue(line) {
  const eq = line.indexOf("=");
  return line.slice(eq + 1).replace(/\s+#.*$/, "").trim();
}

function keyOf(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  const eq = trimmed.indexOf("=");
  return eq > 0 ? trimmed.slice(0, eq).trim() : null;
}

/**
 * Pure: given the current `.env` text, return the completed text and the list
 * of keys it changed. Exported for tests.
 */
export function completeEnv(text, random = randomBytes) {
  const lines = text.split("\n");
  const changed = [];

  const read = (key) => {
    const line = lines.find((l) => keyOf(l) === key);
    return line === undefined ? undefined : lineValue(line);
  };
  const write = (key, value) => {
    const index = lines.findIndex((l) => keyOf(l) === key);
    if (index >= 0) lines[index] = `${key}=${value}`;
    else {
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.splice(lines.length - 1, 0, `${key}=${value}`);
      else lines.push(`${key}=${value}`);
    }
    changed.push(key);
  };
  const needsValue = (value, published) => !value || published.includes(value);

  if (needsValue(read(AUTH), PUBLIC_AUTH_SECRETS)) {
    write(AUTH, random(48).toString("base64url"));
  }

  if (needsValue(read(PII), PUBLIC_PII_KEYS)) {
    write(PII, random(32).toString("base64"));
    const previous = (read(PII_PREVIOUS) ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const missing = PUBLIC_PII_KEYS.filter((key) => !previous.includes(key));
    if (missing.length > 0) write(PII_PREVIOUS, [...previous, ...missing].join(","));
  }

  return { text: lines.join("\n"), changed };
}

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function main() {
  const file = argValue("--file", ".env");
  const example = argValue("--example", ".env.example");
  const created = !existsSync(file);
  const before = created ? readFileSync(example, "utf8") : readFileSync(file, "utf8");
  const { text, changed } = completeEnv(before);

  if (created || changed.length > 0) writeFileSync(file, text, { mode: 0o600 });

  if (created) console.log(`created ${file} from ${example}`);
  if (changed.length > 0) console.log(`generated: ${changed.join(", ")} (values not shown)`);
  if (!created && changed.length === 0) console.log(`${file}: secrets already set; nothing changed`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`init-env: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
