import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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

  it("allows provider credentials only inside standalone external services", async () => {
    const root = path.join(tmpdir(), `problem-studio-nlp-arch-${Date.now()}`);
    mkdirSync(path.join(root, "src", "external-services"), { recursive: true });
    mkdirSync(path.join(root, "src", "generated"), { recursive: true });
    mkdirSync(path.join(root, "src", "application"), { recursive: true });
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ dependencies: {}, devDependencies: {} }));
    writeFileSync(path.join(root, "src", "generated", "buildApp.ts"), "export function buildApp() { return {}; }");
    writeFileSync(
      path.join(root, "src", "external-services", "provider.ts"),
      "export const key = process.env.OPENAI_API_KEY ?? process.env.ANTHROPIC_API_KEY;",
    );
    writeFileSync(path.join(root, "src", "application", "route.ts"), "export const url = process.env.CANONICAL_EXTRACTOR_URL;");

    const { checkNlpArchitecture } = await import("../../scripts/check-nlp-architecture.mjs");
    expect(checkNlpArchitecture(root).ok).toBe(true);

    writeFileSync(path.join(root, "src", "application", "route.ts"), "export const key = process.env.OPENAI_API_KEY;");
    const report = checkNlpArchitecture(root);
    expect(report.ok).toBe(false);
    expect(report.checks).toContainEqual(
      expect.objectContaining({
        name: "only-url-hooks",
        ok: false,
        detail: expect.stringContaining("src/application/route.ts: OPENAI_API_KEY"),
      }),
    );
  });
});
