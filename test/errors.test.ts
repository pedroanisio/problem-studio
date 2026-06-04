// SPECFORGE:GENERATED — error taxonomy contract test
import { describe, it, expect } from "vitest";
import { ERROR_TAXONOMY } from "../src/generated/errors.js";

describe("error taxonomy", () => {
  it("declares status codes for every entry", () => {
    for (const [name, def] of Object.entries(ERROR_TAXONOMY)) {
      expect(def.status, name).toBeGreaterThanOrEqual(100);
    }
  });
  it("has at least one entry", () => {
    expect(Object.keys(ERROR_TAXONOMY).length).toBeGreaterThan(0);
  });
});
