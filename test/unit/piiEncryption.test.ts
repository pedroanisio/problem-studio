import { afterEach, describe, expect, it } from "vitest";

import {
  PII_ENCRYPTION_KEY_ENV,
  decryptEntityPiiForResponse,
  encryptEntityPiiForStorage,
  isEncryptedPiiValue,
} from "../../src/application/compliance/piiEncryption.js";

const TEST_KEY = Buffer.alloc(32, 7).toString("base64");

afterEach(() => {
  delete process.env[PII_ENCRYPTION_KEY_ENV];
});

describe("PII encryption helper", () => {
  it("encrypts only registered Agent PII fields and decrypts them for responses", () => {
    process.env[PII_ENCRYPTION_KEY_ENV] = TEST_KEY;
    const input = {
      type: "human",
      name: "Ada",
      email: "ada@example.com",
      organization: "Analytical Engine Lab",
      credentials: { token: "secret" },
      notes: "private",
    };

    const stored = encryptEntityPiiForStorage("Agent", input);
    expect(stored.name).toBe("Ada");
    for (const field of ["email", "organization", "credentials", "notes"]) {
      expect(stored[field]).not.toEqual(input[field as keyof typeof input]);
      expect(isEncryptedPiiValue(stored[field])).toBe(true);
    }
    expect(decryptEntityPiiForResponse("Agent", stored)).toEqual(input);
  });

  it("uses a fresh IV so equal values do not produce equal ciphertext", () => {
    process.env[PII_ENCRYPTION_KEY_ENV] = TEST_KEY;
    const first = encryptEntityPiiForStorage("Agent", { email: "ada@example.com" });
    const second = encryptEntityPiiForStorage("Agent", { email: "ada@example.com" });

    expect(first.email).not.toBe(second.email);
    expect(decryptEntityPiiForResponse("Agent", first).email).toBe("ada@example.com");
    expect(decryptEntityPiiForResponse("Agent", second).email).toBe("ada@example.com");
  });

  it("passes through non-PII entities and legacy plaintext rows", () => {
    expect(encryptEntityPiiForStorage("Problem", { title: "P" })).toEqual({ title: "P" });
    expect(decryptEntityPiiForResponse("Agent", { email: "legacy@example.com" })).toEqual({
      email: "legacy@example.com",
    });
  });

  it("rejects PII writes when no encryption key is configured", () => {
    expect(() => encryptEntityPiiForStorage("Agent", { email: "ada@example.com" })).toThrow(
      /PII encryption key/,
    );
  });
});
