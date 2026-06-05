import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("conservative NLP/LLM architecture guard", () => {
  it("is exposed as a package verification script", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts?: Record<string, string> };

    expect(pkg.scripts?.["check:nlp-architecture"]).toBe("node scripts/check-nlp-architecture.mjs");
  });

  it("passes the provider-neutral backend architecture audit", async () => {
    const { checkNlpArchitecture } = await import("../../scripts/check-nlp-architecture.mjs");
    const report = checkNlpArchitecture(process.cwd());

    expect(report.ok).toBe(true);
    expect(report.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "no-provider-sdk-dependencies", ok: true }),
        expect.objectContaining({ name: "no-provider-sdk-imports", ok: true }),
        expect.objectContaining({ name: "only-url-hooks", ok: true }),
        expect.objectContaining({ name: "external-services-not-mounted", ok: true }),
      ]),
    );
  });
});
