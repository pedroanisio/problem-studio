// SPECFORGE:GENERATED — AskQuestion command schema test
import { describe, it, expect } from "vitest";
import { AskQuestionCommandSchema } from "../src/generated/types.js";

describe("AskQuestion command schema", () => {
  it("accepts empty input because no fields are required", () => {
    const r = AskQuestionCommandSchema.safeParse({});
    expect(r.success).toBe(true);
  });
  it("is callable", () => {
    expect(typeof AskQuestionCommandSchema.safeParse).toBe("function");
  });
});
