import { describe, expect, it } from "vitest";
import { z } from "zod";

import { validationErrorFromRules, validationErrorFromZod } from "../src/application/errors/validation.js";

describe("validation error envelope helpers", () => {
  it("maps Zod issues into JSON-pointer validation violations", () => {
    const schema = z.object({
      problemId: z.string().min(1),
      targetClauses: z.array(z.string().min(1)),
    });
    const parsed = schema.safeParse({ problemId: "", targetClauses: ["ok", ""] });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const error = validationErrorFromZod(parsed.error);

    expect(error.errorClass).toBe("validation_failed");
    expect(error.extra.violations).toEqual([
      { path: "/problemId", rule: "too_small", expected: expect.stringContaining("Too small") },
      { path: "/targetClauses/1", rule: "too_small", expected: expect.stringContaining("Too small") },
    ]);
  });

  it("maps domain-law rule failures into one violation per rule", () => {
    const error = validationErrorFromRules("claim state is inconsistent", [
      "qualityStatus VRF requires lifecyclePhase ACT",
      "confidenceLevel high is inconsistent with qualityStatus RFT",
    ]);

    expect(error.errorClass).toBe("validation_failed");
    expect(error.extra.violations).toEqual([
      { path: "/", rule: "domain-rule", expected: "qualityStatus VRF requires lifecyclePhase ACT" },
      { path: "/", rule: "domain-rule", expected: "confidenceLevel high is inconsistent with qualityStatus RFT" },
    ]);
  });
});
