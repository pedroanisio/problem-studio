// TDD (red) — A1: the enforced rules must be readable over the API, not only
// from the source.
//
// `GET /frame/vocabulary` already serves the live enums and the transition
// matrix "read from the same constants the write path enforces, so it cannot
// drift from what the API actually does". The laws deserve the same treatment
// and do not have it: an agent that receives `law: "VISION:methodic-doubt"` in
// a refusal has nowhere to look it up.
import { beforeEach, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";
import { __resetRateLimit } from "../../src/generated/middleware/rateLimit.js";
import { LAW_IDS, LAW_REGISTRY } from "../../src/domain/laws.js";

beforeEach(() => __resetRateLimit());

async function laws() {
  const { app } = await getRouteHarness();
  const res = await app.inject({ method: "GET", url: "/frame/laws" });
  return { res, body: res.statusCode === 200 ? res.json() : null };
}

describe("A1 — GET /frame/laws", () => {
  it("is public, like the vocabulary it sits beside", async () => {
    // A refusal names a law; resolving that name must not itself require a
    // credential, or the envelope is only half-actionable.
    const { res } = await laws();
    expect(res.statusCode, res.body).toBe(200);
  });

  it("serves exactly the registry — no more, no less", async () => {
    const { body } = await laws();
    expect(body.laws.map((l: any) => l.id).sort()).toEqual([...LAW_IDS].sort());
  });

  it("carries what an agent needs to act: title, source, and the rules it emits", async () => {
    const { body } = await laws();
    const c2 = body.laws.find((l: any) => l.id === "C2");
    expect(c2.title).toBe(LAW_REGISTRY["C2"].title);
    expect(c2.source).toBeTruthy();
    expect(c2.rules).toEqual(LAW_REGISTRY["C2"].rules);
  });

  it("states, per law, whether anything DETECTS a violation written around the gate", async () => {
    // The honest field. Today every answer is "no detector" — that is the gap
    // this plan exists to close, and a view that omitted it would imply a
    // coverage the system does not have.
    const { body } = await laws();
    for (const law of body.laws) {
      expect(law, `${law.id} must say whether it is detected`).toHaveProperty("detector");
      expect(law, `${law.id} must say whether a database backstop exists`).toHaveProperty("backstop");
    }
  });

  it("summarises coverage, so 'not checked' is never mistaken for 'clean'", async () => {
    const { body } = await laws();
    expect(body.coverage.total).toBe(LAW_IDS.length);
    expect(body.coverage).toHaveProperty("withDetector");
    expect(body.coverage).toHaveProperty("withBackstop");
    // Stated plainly at the top level rather than left to be counted by hand.
    expect(body.coverage.withDetector).toBe(LAW_IDS.filter((id) => LAW_REGISTRY[id].detector !== null).length);
  });

  it("is derived from the same constants the gates use", async () => {
    // The anti-drift property. If this were a hand-written list it would rot,
    // which is the failure mode the registry exists to prevent.
    const { body } = await laws();
    for (const law of body.laws) {
      expect(LAW_REGISTRY[law.id as keyof typeof LAW_REGISTRY]).toBeDefined();
    }
  });
});
