// Unit tests for webhook signature helpers and the relay worker/seed surface.
import { describe, it, expect } from "vitest";
import { signPayload, verifySignature } from "../../src/generated/webhooks/signer.js";
import { startWebhookWorker, stopWebhookWorker } from "../../src/generated/webhooks/worker.js";
import { seedWebhookSubscriptions, DECLARED_WEBHOOK_SUBSCRIPTIONS } from "../../src/generated/webhooks/seed.js";

const SECRET = "whsec_test";

describe("signPayload", () => {
  it("produces a t=<ts>,v1=<hex> envelope (sha256 default)", () => {
    const sig = signPayload(SECRET, "{}", 1700000000);
    expect(sig).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
  });
  it("uses sha512 when the scheme requests it", () => {
    const sig = signPayload(SECRET, "{}", 1700000000, "hmac_sha512");
    expect(sig).toMatch(/^t=1700000000,v1=[0-9a-f]{128}$/);
  });
});

describe("verifySignature", () => {
  const now = 1700000000;
  it("accepts a signature it just produced", () => {
    const sig = signPayload(SECRET, "body", now);
    expect(verifySignature(SECRET, "body", sig, "hmac_sha256", now)).toBe(true);
  });
  it("accepts a sha512 signature under the matching scheme", () => {
    const sig = signPayload(SECRET, "body", now, "hmac_sha512");
    expect(verifySignature(SECRET, "body", sig, "hmac_sha512", now)).toBe(true);
  });
  it("rejects a tampered body", () => {
    const sig = signPayload(SECRET, "body", now);
    expect(verifySignature(SECRET, "TAMPERED", sig, "hmac_sha256", now)).toBe(false);
  });
  it("rejects a signature outside the timestamp tolerance", () => {
    const sig = signPayload(SECRET, "body", now);
    expect(verifySignature(SECRET, "body", sig, "hmac_sha256", now + 10_000, 300)).toBe(false);
  });
  it("rejects a malformed header with no v1 component", () => {
    expect(verifySignature(SECRET, "body", "t=1700000000", "hmac_sha256", now)).toBe(false);
  });
  it("rejects a header with a non-numeric timestamp", () => {
    expect(verifySignature(SECRET, "body", "t=abc,v1=deadbeef", "hmac_sha256", now)).toBe(false);
  });
  it("rejects a v1 of the wrong length (length guard before timingSafeEqual)", () => {
    const sig = signPayload(SECRET, "body", now);
    const shortened = sig.slice(0, -10);
    expect(verifySignature(SECRET, "body", shortened, "hmac_sha256", now)).toBe(false);
  });
  it("parses a header part that has no '=' as an empty value", () => {
    // The `idx === -1` branch of the part parser: a bare token with no '='.
    expect(verifySignature(SECRET, "body", "bare,t=1,v1=x", "hmac_sha256", now)).toBe(false);
  });
});

describe("webhook relay surface", () => {
  it("declares the spec subscription set (currently empty — configured at runtime)", () => {
    expect(DECLARED_WEBHOOK_SUBSCRIPTIONS).toEqual([]);
  });
  it("startWebhookWorker starts an unref'd loop, is idempotent, and stops cleanly", async () => {
    // Long interval so the loop never fires during the test; we stop it immediately.
    await expect(startWebhookWorker(3_600_000)).resolves.toBeUndefined();
    await expect(startWebhookWorker(3_600_000)).resolves.toBeUndefined();
    stopWebhookWorker();
  });
  it("seedWebhookSubscriptions is a no-op when no subscriptions are declared", async () => {
    await expect(seedWebhookSubscriptions()).resolves.toBeUndefined();
  });
});
