// SPECFORGE:GENERATED — CommitSession command schema test
import { describe, it, expect } from "vitest";
import { CommitSessionCommandSchema } from "../src/generated/types.js";

describe("CommitSession command schema", () => {
  it("rejects empty input because required fields are missing", () => {
    const r = CommitSessionCommandSchema.safeParse({});
    expect(r.success).toBe(false);
  });
  it("is callable", () => {
    expect(typeof CommitSessionCommandSchema.safeParse).toBe("function");
  });
});
