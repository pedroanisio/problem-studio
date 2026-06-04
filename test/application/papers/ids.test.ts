import { describe, it, expect } from "vitest";
import { slugify, toAcademicId } from "../../../src/application/papers/ids.js";

describe("paper id bridging", () => {
  it("slugify reduces to the [a-z0-9-] alphabet", () => {
    expect(slugify("Hello World!")).toBe("hello-world");
    expect(slugify("EAD0_6F86  X")).toBe("ead0-6f86-x");
    expect(slugify("---")).toBe("x"); // empty → fallback
  });

  it("toAcademicId prefixes a raw id", () => {
    expect(toAcademicId("claim", "C1")).toBe("claim-c1");
    expect(toAcademicId("work", "Newton 1687")).toBe("work-newton-1687");
  });

  it("toAcademicId is idempotent for already-prefixed ids (round-trip safe)", () => {
    expect(toAcademicId("claim", "claim-postulate-light")).toBe("claim-postulate-light");
    expect(toAcademicId("work", "work-newton")).toBe("work-newton");
  });
});
