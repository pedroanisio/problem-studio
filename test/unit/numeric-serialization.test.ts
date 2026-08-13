// TDD (red) — CONTENT-03 (filed by the frame-front session, verified live):
// pg `numeric` columns are string-mode in drizzle, so node-postgres hands the
// mapper "0.62" and the response wire carried a JSON string where the spec
// declares number. The shared serializeRow must coerce exactly the keys that
// are numeric columns — never heuristically by value shape.
import { describe, expect, it } from "vitest";

import { numericKeysOf, serializeRow } from "../../src/application/route-helpers.js";
import { agents, canonicalTripleCandidates, problems, reasoningInferences } from "../../src/generated/db/schema.js";

describe("numericKeysOf", () => {
  it("finds the string-mode numeric columns of a table", () => {
    expect(numericKeysOf(problems).has("verdictConfidence")).toBe(true);
    const agentKeys = numericKeysOf(agents);
    expect(agentKeys.has("temperature")).toBe(true);
    expect(agentKeys.has("trustScore")).toBe(true);
    expect(numericKeysOf(canonicalTripleCandidates).has("confidence")).toBe(true);
    expect(numericKeysOf(reasoningInferences).has("confidence")).toBe(true);
  });

  it("does not flag non-numeric columns", () => {
    const keys = numericKeysOf(problems);
    expect(keys.has("title")).toBe(false);
    expect(keys.has("id")).toBe(false);
  });
});

describe("serializeRow numeric coercion", () => {
  const numericKeys = new Set(["verdictConfidence", "confidence"]);

  it("emits JSON numbers for numeric-column strings, exactly as pg returns them", () => {
    const out = serializeRow({ verdictConfidence: "0.62", confidence: "1.00", title: "t" }, numericKeys);
    expect(out["verdictConfidence"]).toBe(0.62);
    expect(out["confidence"]).toBe(1);
    expect(out["title"]).toBe("t");
  });

  it("never coerces by value shape — a numeric-looking string in a text column stays a string", () => {
    const out = serializeRow({ title: "0.62", locator: "123" }, numericKeys);
    expect(out["title"]).toBe("0.62");
    expect(out["locator"]).toBe("123");
  });

  it("passes through values that are already numbers", () => {
    expect(serializeRow({ verdictConfidence: 0.62 }, numericKeys)["verdictConfidence"]).toBe(0.62);
  });

  it("keeps an unparseable value in a numeric column as-is rather than emitting NaN", () => {
    expect(serializeRow({ verdictConfidence: "not-a-number" }, numericKeys)["verdictConfidence"]).toBe(
      "not-a-number",
    );
  });

  it("preserves the existing contract: null omitted, Date → ISO string", () => {
    const now = new Date("2026-08-13T12:00:00.000Z");
    const out = serializeRow({ a: null, b: now, verdictConfidence: "0.10" }, numericKeys);
    expect("a" in out).toBe(false);
    expect(out["b"]).toBe("2026-08-13T12:00:00.000Z");
    expect(out["verdictConfidence"]).toBe(0.1);
  });

  it("works without a numericKeys argument (no coercion, old behavior)", () => {
    expect(serializeRow({ verdictConfidence: "0.62" })["verdictConfidence"]).toBe("0.62");
  });
});
