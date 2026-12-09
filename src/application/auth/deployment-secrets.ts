// Boot-time refusal of known-public and malformed deployment secrets.
//
// Before this guard, docker-compose.yml shipped a committed fallback for
// AUTH_ACCESS_TOKEN_SECRET and the server accepted any non-empty value. That
// secret signs `local.<payload>.<sig>` bearers, including role "ops_admin"
// (ADR-0025), so anyone who has read this repository could mint a token that
// drives every tenant on an instance booted with it. The tunnel preflight
// (scripts/check-tunnel-safety.mjs) refused only on one exposure path; this
// guard refuses on every path, because the server is the one component every
// deployment runs.
//
// The rules are few and each is a property of the value, not of the
// environment's intent:
//   • a value published in this repository is never a secret — refused always;
//   • a short HMAC key is brute-forceable offline — refused in production;
//   • a PII key that does not decode to 32 bytes cannot encrypt — refused in
//     production, instead of 422-ing every /agents write after boot.

import { PII_ENCRYPTION_KEY_ENV, PII_ENCRYPTION_PREVIOUS_KEYS_ENV } from "../compliance/piiEncryption.js";

export const AUTH_SECRET_ENV = "AUTH_ACCESS_TOKEN_SECRET" as const;

/** Values this repository has published as defaults. Never accepted as a signing secret. */
export const PUBLIC_AUTH_SECRETS: readonly string[] = ["local-dev-secret-change-me"];

/**
 * The PII key docker-compose.yml used to default to: the base64 of the ASCII
 * placeholder "problem-studio-local-dev-pii-32B". Refused as the CURRENT key;
 * accepted as a previous (decrypt-only) key, so data written under it before
 * the default was removed stays readable. Decrypting with a public key adds no
 * exposure: an attacker able to write envelopes into the database can already
 * write plaintext PII, which reads back verbatim.
 */
export const PUBLIC_PII_KEYS: readonly string[] = ["cHJvYmxlbS1zdHVkaW8tbG9jYWwtZGV2LXBpaS0zMkI="];

/** HMAC-SHA256 key floor, matching scripts/check-tunnel-safety.mjs. */
export const MIN_AUTH_SECRET_LENGTH = 32;

type Env = Readonly<Record<string, string | undefined>>;

function decodesTo32Bytes(value: string): boolean {
  return Buffer.from(value, "base64").length === 32;
}

/** Every reason the given environment must not boot. Empty means safe to boot. */
export function deploymentSecretProblems(env: Env): string[] {
  const problems: string[] = [];
  const production = env.NODE_ENV === "production";
  const fix = "generate one with `make env` (or: openssl rand -base64 48) and restart";

  const authSecret = env[AUTH_SECRET_ENV];
  if (authSecret) {
    if (PUBLIC_AUTH_SECRETS.includes(authSecret)) {
      problems.push(
        `${AUTH_SECRET_ENV} is a value published in this repository; anyone can mint an ops_admin bearer with it — ${fix}`,
      );
    } else if (production && authSecret.length < MIN_AUTH_SECRET_LENGTH) {
      problems.push(
        `${AUTH_SECRET_ENV} is ${authSecret.length} characters; an HMAC key shorter than ${MIN_AUTH_SECRET_LENGTH} is brute-forceable offline — ${fix}`,
      );
    }
  }

  const piiKey = env[PII_ENCRYPTION_KEY_ENV];
  if (piiKey) {
    if (PUBLIC_PII_KEYS.includes(piiKey)) {
      problems.push(
        `${PII_ENCRYPTION_KEY_ENV} is a value published in this repository, so Agent PII encrypted with it is readable by anyone — ` +
          `generate a new one with \`make env\`; to keep reading data written under the old key, list it in ${PII_ENCRYPTION_PREVIOUS_KEYS_ENV}`,
      );
    } else if (production && !decodesTo32Bytes(piiKey)) {
      problems.push(`${PII_ENCRYPTION_KEY_ENV} must be base64 that decodes to exactly 32 bytes`);
    }
  }

  const previous = env[PII_ENCRYPTION_PREVIOUS_KEYS_ENV];
  if (previous) {
    const entries = previous
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    const malformed = entries.filter((entry) => !decodesTo32Bytes(entry));
    if (malformed.length > 0) {
      problems.push(
        `${PII_ENCRYPTION_PREVIOUS_KEYS_ENV} has ${malformed.length} entr${malformed.length === 1 ? "y" : "ies"} that do not decode to 32 bytes`,
      );
    }
  }

  return problems;
}

export class UnsafeDeploymentSecretsError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`refusing to start: ${problems.length} unsafe deployment secret(s)\n  - ${problems.join("\n  - ")}`);
    this.name = "UnsafeDeploymentSecretsError";
  }
}

/** Throws UnsafeDeploymentSecretsError when the environment must not boot. */
export function assertDeploymentSecrets(env: Env): void {
  const problems = deploymentSecretProblems(env);
  if (problems.length > 0) throw new UnsafeDeploymentSecretsError(problems);
}
