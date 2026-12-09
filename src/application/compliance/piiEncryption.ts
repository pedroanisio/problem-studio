import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { PII_FIELDS_BY_ENTITY } from "../../generated/piiRegistry.js";
import { log } from "../../generated/middleware/observability.js";
import { Errors } from "../errors/factories.js";

export const PII_ENCRYPTION_KEY_ENV = "PII_ENCRYPTION_KEY_BASE64" as const;
/**
 * Decrypt-only keys, comma-separated base64. Rotation support: writes always
 * use PII_ENCRYPTION_KEY_BASE64; reads try it first, then each previous key in
 * order. Without this, changing the current key makes every envelope written
 * under the old one unreadable (the field is omitted, see decryptEntityPiiForResponse).
 */
export const PII_ENCRYPTION_PREVIOUS_KEYS_ENV = "PII_ENCRYPTION_PREVIOUS_KEYS_BASE64" as const;

const ALGORITHM = "aes-256-gcm" as const;
const ENVELOPE_PREFIX = "enc:v1:";

interface PiiEncryptionEnvelope {
  alg: typeof ALGORITHM;
  v: 1;
  iv: string;
  tag: string;
  data: string;
}

function entityPiiFields(entityName: string): readonly string[] {
  return PII_FIELDS_BY_ENTITY[entityName] ?? [];
}

function hasPresentPiiValue(entityName: string, row: Record<string, unknown>): boolean {
  return entityPiiFields(entityName).some((field) => row[field] !== undefined && row[field] !== null);
}

function encryptionConfigError(): Error {
  return Errors.validationFailed(
    `${PII_ENCRYPTION_KEY_ENV} must be configured with a 32-byte base64 PII encryption key before storing Agent PII`,
  );
}

function encryptionKey(): Buffer {
  const raw = process.env[PII_ENCRYPTION_KEY_ENV];
  if (!raw) throw encryptionConfigError();
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw encryptionConfigError();
  return key;
}

/**
 * The previous (decrypt-only) keys. A malformed entry is skipped rather than
 * thrown on: the boot guard (deployment-secrets.ts) refuses to start with one,
 * so reaching here with a bad entry means the guard was bypassed, and failing
 * every read for it would turn a config typo into an outage.
 */
function previousEncryptionKeys(): Buffer[] {
  const raw = process.env[PII_ENCRYPTION_PREVIOUS_KEYS_ENV];
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => Buffer.from(entry, "base64"))
    .filter((key) => key.length === 32);
}

function aadFor(field: string): Buffer {
  return Buffer.from(`problem-studio-pii:${field}:v1`, "utf8");
}

function encodeEnvelope(envelope: PiiEncryptionEnvelope): string {
  return `${ENVELOPE_PREFIX}${Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url")}`;
}

function decodeEnvelope(value: string): PiiEncryptionEnvelope | null {
  if (!value.startsWith(ENVELOPE_PREFIX)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value.slice(ENVELOPE_PREFIX.length), "base64url").toString("utf8")) as Partial<PiiEncryptionEnvelope>;
    if (
      decoded.alg !== ALGORITHM ||
      decoded.v !== 1 ||
      typeof decoded.iv !== "string" ||
      typeof decoded.tag !== "string" ||
      typeof decoded.data !== "string"
    ) {
      return null;
    }
    return decoded as PiiEncryptionEnvelope;
  } catch {
    return null;
  }
}

function encryptValue(value: unknown, field: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  cipher.setAAD(aadFor(field));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return encodeEnvelope({
    alg: ALGORITHM,
    v: 1,
    iv: iv.toString("base64url"),
    tag: cipher.getAuthTag().toString("base64url"),
    data: data.toString("base64url"),
  });
}

function decryptWithKey(envelope: PiiEncryptionEnvelope, field: string, key: Buffer): unknown {
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(envelope.iv, "base64url"));
  decipher.setAAD(aadFor(field));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as unknown;
}

function decryptValue(value: string, field: string): unknown {
  const envelope = decodeEnvelope(value);
  if (!envelope) return value;
  // Current key first, then each previous key. AES-GCM authenticates, so a
  // wrong key fails loudly (never yields garbage); the first key that
  // authenticates the envelope is the one it was written under.
  const keys = [encryptionKey(), ...previousEncryptionKeys()];
  let lastError: unknown;
  for (const key of keys) {
    try {
      return decryptWithKey(envelope, field, key);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export function isEncryptedPiiValue(value: unknown): boolean {
  return typeof value === "string" && decodeEnvelope(value) !== null;
}

export function encryptEntityPiiForStorage(entityName: string, row: Record<string, unknown>): Record<string, unknown> {
  const fields = entityPiiFields(entityName);
  if (!fields.length) return { ...row };
  if (!hasPresentPiiValue(entityName, row)) return { ...row };

  const out = { ...row };
  for (const field of fields) {
    const value = out[field];
    if (value === undefined || value === null || isEncryptedPiiValue(value)) continue;
    out[field] = encryptValue(value, field);
  }
  return out;
}

export function decryptEntityPiiForResponse(entityName: string, row: Record<string, unknown>): Record<string, unknown> {
  const fields = entityPiiFields(entityName);
  if (!fields.length) return { ...row };

  const out = { ...row };
  for (const field of fields) {
    const value = out[field];
    if (typeof value === "string" && isEncryptedPiiValue(value)) {
      try {
        out[field] = decryptValue(value, field);
      } catch (err) {
        // AES-GCM auth failure: the envelope was written under a key (or AAD
        // version) the server no longer holds. One unreadable field must not
        // take down the whole read — before this catch, a single stale row
        // 500'd every GET /agents (2026-08-13 frame-front UAT blocker). The
        // field is redacted BY OMISSION: absent is the contract's shape for
        // an unavailable value (v3.1.0 sparse-row rule) and is schema-safe
        // for both string and jsonb PII columns, where a sentinel string
        // would break spec-validating consumers. The loss of access is NOT
        // silent: one structured warning per field names the row so the
        // operator can repair or re-key it.
        log.warn(
          {
            entity: entityName,
            field,
            rowId: typeof row.id === "string" ? row.id : undefined,
            reason: err instanceof Error ? err.message : String(err),
          },
          "pii.decrypt_failed: redacting field by omission (stale key or corrupted envelope)",
        );
        delete out[field];
      }
    }
  }
  return out;
}
