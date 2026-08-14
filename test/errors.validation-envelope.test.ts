import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  jsonPointer,
  validationErrorForField,
  validationErrorFromRules,
  validationErrorFromZod,
} from "../src/application/errors/validation.js";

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
    const error = validationErrorFromRules(
      "claim state is inconsistent",
      ["qualityStatus VRF requires lifecyclePhase ACT", "confidenceLevel high is inconsistent with qualityStatus RFT"],
      { rule: "claim-state-legality", law: "ADR-0003:claim-state-legality" },
    );

    expect(error.errorClass).toBe("validation_failed");
    expect(error.extra.violations).toEqual([
      { path: "/", rule: "claim-state-legality", expected: "qualityStatus VRF requires lifecyclePhase ACT" },
      { path: "/", rule: "claim-state-legality", expected: "confidenceLevel high is inconsistent with qualityStatus RFT" },
    ]);
    expect(error.law).toBe("ADR-0003:claim-state-legality");
  });

  it("uses explicit fallback violations when structured validation detail is absent", () => {
    expect(jsonPointer([])).toBe("/");
    expect(jsonPointer(["a/b", "c~d"])).toBe("/a~1b/c~0d");

    const zodFallback = validationErrorFromZod(undefined, "payload missing");
    expect(zodFallback.errorClass).toBe("validation_failed");
    expect(zodFallback.extra.violations).toEqual([
      { path: "/", rule: "invalid_request", expected: "payload missing" },
    ]);

    const field = validationErrorForField({
      message: "bad tenant id",
      path: "/tenantId",
      rule: "tenant-format",
      expected: "slug",
      value: "bad tenant",
    });
    expect(field.extra.violations).toEqual([
      { path: "/tenantId", rule: "tenant-format", expected: "slug", value: "bad tenant" },
    ]);

    const rulesFallback = validationErrorFromRules("one rule", [], { path: "/body", rule: "custom-rule" });
    expect(rulesFallback.extra.violations).toEqual([
      { path: "/body", rule: "custom-rule", expected: "one rule" },
    ]);
  });
});
