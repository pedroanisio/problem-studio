import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { PII_FIELDS_BY_ENTITY } from "../../generated/piiRegistry.js";
import { Errors } from "../errors/factories.js";

export const PII_ENCRYPTION_KEY_ENV = "PII_ENCRYPTION_KEY_BASE64" as const;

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

function decryptValue(value: string, field: string): unknown {
  const envelope = decodeEnvelope(value);
  if (!envelope) return value;
  const decipher = createDecipheriv(ALGORITHM, encryptionKey(), Buffer.from(envelope.iv, "base64url"));
  decipher.setAAD(aadFor(field));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as unknown;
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
      out[field] = decryptValue(value, field);
    }
  }
  return out;
}
