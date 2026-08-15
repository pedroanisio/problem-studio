// Unit tests for the shared timestamp coercion.
//
// This is the fix for a real bug (ADR-0022): `String(dateObject)` renders a Date
// WITHOUT milliseconds, so a comparison written through String() silently
// truncates both sides to whole seconds. Every watermark, expiry and cursor
// comparison now goes through here, so the sub-millisecond behaviour is pinned
// once rather than re-derived (and re-broken) per call site.
import { describe, expect, it } from "vitest";

import { millis, toDate } from "../../src/domain/time.js";

describe("millis", () => {
  it("PRESERVES milliseconds on a Date — the whole reason this exists", () => {
    const d = new Date("2026-08-15T00:31:07.211Z");
    expect(millis(d)).toBe(d.getTime());
    expect(millis(d) % 1000).toBe(211);
  });

  it("shows what the old String(date) path lost", () => {
    const d = new Date("2026-08-15T00:31:07.211Z");
    // The bug, demonstrated: the locale rendering has no millisecond field, so
    // two events 999ms apart could compare equal.
    expect(new Date(String(d)).getTime() % 1000).toBe(0);
    expect(millis(d)).not.toBe(new Date(String(d)).getTime());
  });

  it("parses an ISO string with milliseconds intact", () => {
    expect(millis("2026-08-15T00:31:07.211Z")).toBe(Date.parse("2026-08-15T00:31:07.211Z"));
  });

  it("orders two timestamps inside the same second correctly", () => {
    const earlier = new Date("2026-08-15T00:31:07.100Z");
    const later = new Date("2026-08-15T00:31:07.900Z");
    expect(millis(later) > millis(earlier)).toBe(true);
  });
});

describe("toDate", () => {
  it("returns a Date unchanged", () => {
    const d = new Date("2026-08-15T00:31:07.211Z");
    expect(toDate(d)).toBe(d);
  });

  it("builds a Date from an ISO string, milliseconds intact", () => {
    expect(toDate("2026-08-15T00:31:07.211Z").getTime()).toBe(Date.parse("2026-08-15T00:31:07.211Z"));
  });
});
