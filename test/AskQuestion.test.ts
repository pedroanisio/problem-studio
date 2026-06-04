// SPECFORGE:GENERATED — AskQuestion command schema test
// Updated: the create command now carries the Question entity's client-supplied
// fields (problemId/question/priority required; status defaults to "open").
import { describe, it, expect } from "vitest";
import { AskQuestionCommandSchema } from "../src/generated/types.js";

describe("AskQuestion command schema", () => {
  it("rejects empty input because required fields are missing", () => {
    const r = AskQuestionCommandSchema.safeParse({});
    expect(r.success).toBe(false);
  });
  it("accepts a minimal payload and defaults status to 'open'", () => {
    const r = AskQuestionCommandSchema.safeParse({ problemId: "p1", question: "Q?", priority: "high" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.status).toBe("open");
  });
  it("is callable", () => {
    expect(typeof AskQuestionCommandSchema.safeParse).toBe("function");
  });
});
