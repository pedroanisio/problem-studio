// SPECFORGE:GENERATED — CreateStudio command schema test
// Updated: the create command now carries the Studio entity's client-supplied
// fields (problemId/name/goal required; status defaults to "active").
import { describe, it, expect } from "vitest";
import { CreateStudioCommandSchema } from "../src/generated/types.js";

describe("CreateStudio command schema", () => {
  it("rejects empty input because required fields are missing", () => {
    const r = CreateStudioCommandSchema.safeParse({});
    expect(r.success).toBe(false);
  });
  it("accepts a minimal payload and defaults status to 'active'", () => {
    const r = CreateStudioCommandSchema.safeParse({ problemId: "p1", name: "S", goal: "g" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.status).toBe("active");
  });
  it("is callable", () => {
    expect(typeof CreateStudioCommandSchema.safeParse).toBe("function");
  });
});
