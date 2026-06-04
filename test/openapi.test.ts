// SPECFORGE:GENERATED — OpenAPI 3.1 self-test
import { describe, it, expect } from "vitest";
import { openapi } from "../src/generated/openapi.js";

describe("openapi", () => {
  it("declares 3.1.0", () => {
    expect(openapi.openapi).toBe("3.1.0");
  });
});
