// Regression tests for the frame-front UAT blocker (2026-08-13): one agent
// row whose PII envelope was encrypted under a stale key made GET /agents
// 500 for every caller — decryptEntityPiiForResponse let the AES-GCM
// auth-tag failure ("Unsupported state or unable to authenticate data")
// escape, and the CRUD list path turned one poisoned row into a dead
// endpoint. The contract pinned here: an undecryptable PII field is
// REDACTED BY OMISSION (the field is absent from the response — schema-safe
// for string and jsonb fields alike, and consistent with the v3.1.0 rule
// that unavailable values are absent, never null) and a structured warning
// is logged naming entity/field/row. Decryptable fields in the same row and
// other rows are untouched.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const warnSpy = vi.hoisted(() => vi.fn());
vi.mock("../../src/generated/middleware/observability.js", () => ({
  log: { warn: warnSpy, info: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() },
}));

import {
  PII_ENCRYPTION_KEY_ENV,
  decryptEntityPiiForResponse,
  encryptEntityPiiForStorage,
} from "../../src/application/compliance/piiEncryption.js";

const KEY_A = Buffer.alloc(32, 7).toString("base64");
const KEY_B = Buffer.alloc(32, 8).toString("base64");

beforeEach(() => {
  warnSpy.mockClear();
  process.env[PII_ENCRYPTION_KEY_ENV] = KEY_A;
});

afterEach(() => {
  delete process.env[PII_ENCRYPTION_KEY_ENV];
});

describe("decryptEntityPiiForResponse under a stale envelope", () => {
  it("omits an undecryptable field instead of throwing, keeping the rest of the row", () => {
    const stored = encryptEntityPiiForStorage("Agent", {
      id: "agent-1",
      name: "Seed Asserter",
      notes: "written under key A",
    });
    process.env[PII_ENCRYPTION_KEY_ENV] = KEY_B;

    const out = decryptEntityPiiForResponse("Agent", stored);

    expect(out.name).toBe("Seed Asserter");
    expect(out.id).toBe("agent-1");
    expect("notes" in out, "undecryptable PII must be absent, not null/ciphertext").toBe(false);
  });

  it("redacts only the failing fields in a mixed row", () => {
    const underA = encryptEntityPiiForStorage("Agent", { id: "agent-2", notes: "old-key note" });
    process.env[PII_ENCRYPTION_KEY_ENV] = KEY_B;
    const underB = encryptEntityPiiForStorage("Agent", { email: "b@example.com" });
    const row = { ...underA, email: underB.email };

    const out = decryptEntityPiiForResponse("Agent", row);

    expect(out.email).toBe("b@example.com");
    expect("notes" in out).toBe(false);
  });

  it("logs a structured warning naming entity, field, and row id for each failure", () => {
    const stored = encryptEntityPiiForStorage("Agent", { id: "agent-3", notes: "n", email: "e@x.y" });
    process.env[PII_ENCRYPTION_KEY_ENV] = KEY_B;

    decryptEntityPiiForResponse("Agent", stored);

    expect(warnSpy).toHaveBeenCalledTimes(2);
    const contexts = warnSpy.mock.calls.map(([ctx]) => ctx as Record<string, unknown>);
    for (const ctx of contexts) {
      expect(ctx.entity).toBe("Agent");
      expect(ctx.rowId).toBe("agent-3");
      expect(["notes", "email"]).toContain(ctx.field);
    }
  });

  it("still decrypts normally when the key matches", () => {
    const stored = encryptEntityPiiForStorage("Agent", { id: "agent-4", notes: "same key" });
    const out = decryptEntityPiiForResponse("Agent", stored);
    expect(out.notes).toBe("same key");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("passes plaintext (non-envelope) values through untouched", () => {
    const out = decryptEntityPiiForResponse("Agent", { id: "agent-5", notes: "never encrypted" });
    expect(out.notes).toBe("never encrypted");
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
