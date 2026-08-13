// M3 regression guard (BEST_PRACTICES_ALIGNMENT.md): the API's evolution
// policy must be an explicit, published decision — not an accident of
// unversioned routes. ADR-0006 records the versioned-hard-cutover policy
// for pinned consumers; this test keeps the record present, accepted, and
// carrying the load-bearing clauses (the revisit trigger above all: the
// policy self-invalidates once consumers stop pinning).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ADR_PATH = path.resolve(process.cwd(), "docs/adr/0006-api-evolution-policy.md");

describe("API evolution policy (ADR-0006)", () => {
  const adr = fs.readFileSync(ADR_PATH, "utf8");

  it("exists and is accepted", () => {
    expect(adr).toContain("status: accepted");
    expect(adr).toContain("ADR-0006");
  });

  it("pins the load-bearing policy clauses", () => {
    // One version in production — the explicit rejection of parallel-run
    // lifecycles is the decision; losing this sentence loses the ADR.
    expect(adr).toContain("One version in production");
    // Whole-API semver tied to the served spec version.
    expect(adr).toContain("Whole-API semantic versioning");
    // Every break rides a major and lands in the changelog.
    expect(adr).toContain("Every break is recorded");
    // The consumer contract that makes hard cutover legitimate at all.
    expect(adr).toContain("Consumers pin; upgrades are deliberate");
  });

  it("names the revisit trigger that bounds the policy's validity", () => {
    expect(adr).toContain("Revisit trigger");
    expect(adr).toContain("Two in Production");
  });

  it("is the policy the changelog actually practices (major bump documented breaks)", () => {
    const changelog = fs.readFileSync(path.resolve(process.cwd(), "CHANGELOG.md"), "utf8");
    // The 3.0.0 hard cutover this ADR retroactively governs must remain
    // documented as a major-version break.
    expect(changelog).toContain("## [3.0.0]");
    expect(changelog).toContain("Major bump");
  });

  it("is machine-visible in the served spec and the spec version tracks the package version", async () => {
    const { openapi } = await import("../../src/generated/openapi.js");
    const info = openapi.info as Record<string, unknown>;
    const policy = info["x-evolution-policy"] as { policy?: string; adr?: string } | undefined;
    expect(policy?.policy).toBe("versioned-hard-cutover");
    expect(policy?.adr).toContain("0006-api-evolution-policy");
    // "Whole-API semantic versioning" (ADR-0006 §2.2) is only real if the
    // served spec version equals the package version — this exact drift
    // shipped once (spec stuck at 3.0.0 while the package moved to 3.0.1).
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8"));
    expect(info.version).toBe(pkg.version);
  });
});
