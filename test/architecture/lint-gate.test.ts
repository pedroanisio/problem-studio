// M1 regression guard (BEST_PRACTICES_ALIGNMENT.md): the repo had executable
// drift guards for every derived artifact but no lint layer over the source
// itself. This test keeps the layer wired end to end: the config exists, the
// npm script runs Biome, the dependency is exact-pinned, and CI actually
// executes the gate. Any of these silently disappearing re-opens finding M1.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

describe("lint gate (M1)", () => {
  it("has a Biome config with the linter enabled and mass-reformat disabled", () => {
    const config = JSON.parse(read("biome.json"));
    expect(config.linter?.enabled).toBe(true);
    expect(config.linter?.rules?.recommended).toBe(true);
    // The adopted scope is linting; formatting stays off so the gate never
    // demands a whole-repo reformat commit.
    expect(config.formatter?.enabled).toBe(false);
  });

  it("exposes the gate as `npm run lint` backed by an exact-pinned Biome", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.scripts?.lint).toContain("biome lint");
    const pinned = pkg.devDependencies?.["@biomejs/biome"];
    expect(pinned, "@biomejs/biome must be an exact devDependency pin").toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("is executed by CI", () => {
    const ci = read(".github/workflows/ci.yml");
    expect(ci).toContain("npm run lint");
  });
});
