// Verifies the academic-paper validator (scripts/validate-academic-paper.ts)
// against the relativity fixture, AND — critically — that it REJECTS broken
// instances. A validator that only ever returns "valid" verifies nothing
// (PALS's LAW); the negative cases below prove it catches both schema-level
// and cross-entity referential violations.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

import { validateAcademicPaper } from "../../scripts/validate-academic-paper.ts";

const FIXTURE = path.resolve(process.cwd(), "static/fixture/relativity-instance.json");

function loadFixture(): Record<string, any> {
  return JSON.parse(readFileSync(FIXTURE, "utf8"));
}

/** Deep clone so each negative case mutates an isolated copy. */
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

describe("academic-paper validator — relativity fixture", () => {
  it("accepts the relativity instance (structural + referential)", () => {
    const report = validateAcademicPaper(loadFixture());
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.value?.paper.id).toBe("paper-relativity-1920");
    expect(report.value?.claims.length).toBe(14);
  });

  it("rejects a missing required field (paper.title)", () => {
    const bad = clone(loadFixture());
    delete bad.paper.title;
    const report = validateAcademicPaper(bad);
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.path.startsWith("paper.title"))).toBe(true);
  });

  it("rejects a malformed entity id (regex contract)", () => {
    const bad = clone(loadFixture());
    bad.claims[0].id = "not-a-valid-claim-id";
    const report = validateAcademicPaper(bad);
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.path.startsWith("claims.0.id"))).toBe(true);
  });

  it("rejects a dangling foreign key (claim → non-existent section)", () => {
    const bad = clone(loadFixture());
    bad.claims[0].section = "section-does-not-exist";
    const report = validateAcademicPaper(bad);
    expect(report.ok).toBe(false);
    // The referential superRefine, not a per-entity check, must catch this.
    expect(report.issues.length).toBeGreaterThan(0);
  });

  it("rejects a broken derivation reference (claim.derivesFrom → unknown claim)", () => {
    const bad = clone(loadFixture());
    bad.claims.find((c: any) => c.id === "claim-time-dilation").derivesFrom = ["claim-ghost"];
    const report = validateAcademicPaper(bad);
    expect(report.ok).toBe(false);
    expect(report.issues.length).toBeGreaterThan(0);
  });
});
