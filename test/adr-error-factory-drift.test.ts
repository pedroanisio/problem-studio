import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ALLOWED_DIRECT_CONSTRUCTORS = new Set(["src/application/errors/factories.ts"]);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) out.push(...sourceFiles(path));
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

describe("ADR-0001 typed error factory drift", () => {
  it("keeps DomainError construction behind the typed Errors factories", () => {
    const offenders = sourceFiles("src")
      .map((path) => relative(".", path))
      .filter((path) => !ALLOWED_DIRECT_CONSTRUCTORS.has(path))
      .flatMap((path) => {
        const text = readFileSync(path, "utf8");
        return text.includes("new DomainError") ? [path] : [];
      });

    expect(offenders).toEqual([]);
  });
});
