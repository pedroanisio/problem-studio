// Unit tests for the token-bucket rate limiter: the pure consumeToken
// algorithm (refill, exhaustion, idle sweep) and the rateLimit() wrapper that
// throws rate_limited (429) and sets Retry-After.
import { describe, it, expect, beforeEach } from "vitest";
import {
  consumeToken,
  rateLimit,
  quotaKeys,
  __resetRateLimit,
  __bucketCount,
} from "../../src/generated/middleware/rateLimit.js";
import { DomainError } from "../../src/generated/errors.js";

beforeEach(() => __resetRateLimit());

describe("consumeToken", () => {
  it("always allows when rps <= 0 (limiting disabled)", () => {
    expect(consumeToken("k", 0, 0)).toEqual({ allowed: true, retryAfterS: 0 });
  });
  it("allows the first request and creates a bucket", () => {
    expect(consumeToken("k", 5, 1000).allowed).toBe(true);
    expect(__bucketCount()).toBe(1);
  });
  it("denies once the bucket is drained within the same instant", () => {
    for (let i = 0; i < 5; i++) expect(consumeToken("k", 5, 1000).allowed).toBe(true);
    const denied = consumeToken("k", 5, 1000);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterS).toBeGreaterThanOrEqual(1);
  });
  it("refills tokens as time advances", () => {
    for (let i = 0; i < 5; i++) consumeToken("k", 5, 1000);
    expect(consumeToken("k", 5, 1000).allowed).toBe(false);
    // One full second later the bucket has fully refilled.
    expect(consumeToken("k", 5, 2000).allowed).toBe(true);
  });
  it("sweeps idle buckets once the sweep interval elapses", () => {
    consumeToken("stale", 5, 0); // arms the sweep timer
    expect(__bucketCount()).toBe(1);
    // Far in the future: triggers the sweep, which evicts the idle bucket
    // before creating the new one (the size===0 → Infinity branch).
    consumeToken("fresh", 5, 60 * 60 * 1000);
    expect(__bucketCount()).toBe(1); // only "fresh" survives
  });

  it("re-arms the sweep timer when a non-idle bucket survives a sweep", () => {
    consumeToken("keep", 5, 0); // arms sweep at +300000
    // After the sweep interval but within the idle TTL (600000ms): the sweep
    // runs, keeps "keep" (not idle), and re-arms (the size!==0 branch).
    consumeToken("keep", 5, 400000);
    expect(__bucketCount()).toBe(1);
  });
});

describe("rateLimit", () => {
  it("builds both principal and tenant quota keys for authenticated tenant calls", () => {
    expect(quotaKeys({
      auth: { subject: "user-1", tenantId: "tenant-A" },
      tenant: { tenantId: "tenant-A" },
      ip: "9.9.9.9",
    } as any)).toEqual(["sub:user-1", "tenant:tenant-A"]);
  });

  it("falls back to the auth tenant when attachTenant has not run yet", () => {
    expect(quotaKeys({ auth: { tenantId: "tenant-B" }, ip: "9.9.9.9" } as any)).toEqual([
      "ip:9.9.9.9",
      "tenant:tenant-B",
    ]);
  });

  it("does not throw while tokens remain", () => {
    const reply: any = { header: () => {} };
    expect(() => rateLimit({ headers: {}, ip: "9.9.9.9" } as any, reply)).not.toThrow();
  });

  it("throws rate_limited (429) and sets Retry-After once drained", () => {
    // Drain the per-IP bucket deterministically at the current instant, then
    // call rateLimit immediately — the few microseconds of refill cannot
    // restore a whole token, so the wrapper must reject.
    const key = "ip:8.8.8.8";
    const now = Date.now();
    for (let i = 0; i < 25; i++) consumeToken(key, 20, now);
    const headers: Array<[string, string]> = [];
    const reply: any = { header: (n: string, v: string) => headers.push([n, v]) };
    try {
      rateLimit({ headers: {}, ip: "8.8.8.8" } as any, reply);
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).errorClass).toBe("rate_limited");
      expect((e as DomainError).status).toBe(429);
      expect(headers.find(([n]) => n === "Retry-After")).toBeDefined();
    }
  });
});
