import { describe, expect, it } from "vitest";

// Covers the two blind spots closed in scripts/check-doc-drift.mjs:
//   - source-file links in docs (not just .md → .md)
//   - package.json scripts pointing at deleted files
// The first is exercised end-to-end via checkDocDrift over the live tree; the
// second is unit-tested via the pure checkScriptTargets export.

describe("package.json script-target drift", () => {
  it("flags scripts that reference a missing scripts/|src/|test/ file", async () => {
    const { checkScriptTargets } = await import("../../scripts/check-doc-drift.mjs");

    // Reproduces the exact dead-script class found in the doc-hygiene audit:
    // serve:graphql pointed at scripts/graphql_api.py after the file was deleted.
    const exists = (rel: string) => rel === "scripts/check-doc-drift.mjs";
    const problems = checkScriptTargets(
      {
        "check:docs": "node scripts/check-doc-drift.mjs",
        "serve:graphql": "python3 scripts/graphql_api.py",
        "gen:dossier": "python3 scripts/generate_dossier.py",
      },
      exists,
    );

    expect(problems).toEqual([
      "package.json: script 'serve:graphql' references missing file 'scripts/graphql_api.py'",
      "package.json: script 'gen:dossier' references missing file 'scripts/generate_dossier.py'",
    ]);
  });

  it("ignores inline payloads and dist/ build artifacts (no false positives)", async () => {
    const { checkScriptTargets } = await import("../../scripts/check-doc-drift.mjs");

    // dist/generated/server.js is a build output, not a source target — and an
    // env-prefixed multi-file test command must still resolve each real file.
    const exists = (rel: string) =>
      rel === "test/integration/tenant-rls.postgres.test.ts" || rel === "src/generated/server.ts";
    const problems = checkScriptTargets(
      {
        start: "node -e \"if(!fs.existsSync('dist/generated/server.js'))process.exit(1)\" && node dist/generated/server.js",
        dev: "tsx watch src/generated/server.ts",
        "test:postgres-rls":
          "REAL_POSTGRES_DATABASE_URL=postgres://x vitest run test/integration/tenant-rls.postgres.test.ts",
      },
      exists,
    );

    expect(problems).toEqual([]);
  });

  it("tolerates a missing scripts map", async () => {
    const { checkScriptTargets } = await import("../../scripts/check-doc-drift.mjs");
    expect(checkScriptTargets(undefined, () => false)).toEqual([]);
  });
});

describe("doc source-file link + script-target guard (live tree)", () => {
  it("passes the full guard, including source links and script targets", async () => {
    const { checkDocDrift } = await import("../../scripts/check-doc-drift.mjs");
    const { problems } = checkDocDrift(process.cwd());
    expect(problems).toEqual([]);
  });
});
