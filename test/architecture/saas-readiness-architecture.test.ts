import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SAAS_1_DB_MODULES = [
  "src/application/crud/factory.ts",
  "src/application/reasoning/routes.ts",
  "src/application/rdf/export.ts",
  "src/application/evaluation/generativeness.ts",
  "src/application/evaluation/metrics.ts",
  "src/application/evaluation/brief.ts",
  "src/application/import/routes.ts",
  "src/application/papers/persist.ts",
  "src/application/dedup-review.ts",
  "src/application/frame/dossier.ts",
  "src/application/frontier.ts",
] as const;

describe("SaaS readiness architecture", () => {
  it("routes SAAS-1 application database work through currentDb()", () => {
    const directDbImports = SAAS_1_DB_MODULES.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /import\s*\{\s*db\s*\}\s*from\s*["'].*generated\/db\.js["'];/.test(source);
    });

    expect(directDbImports).toEqual([]);
  });
});
