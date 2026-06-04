// SPECFORGE:GENERATED — ResolveQuestion command schema test
import { describe, it, expect } from "vitest";
import { ResolveQuestionCommandSchema } from "../src/generated/types.js";

describe("ResolveQuestion command schema", () => {
  it("rejects empty input because required fields are missing", () => {
    const r = ResolveQuestionCommandSchema.safeParse({});
    expect(r.success).toBe(false);
  });
  it("is callable", () => {
    expect(typeof ResolveQuestionCommandSchema.safeParse).toBe("function");
  });
});
