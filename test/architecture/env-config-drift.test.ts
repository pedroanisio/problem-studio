import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = "src";
const staticEnvReadPattern = /process\.env\.([A-Z][A-Z0-9_]*)/g;
const envExampleKeyPattern = /^\s*([A-Z][A-Z0-9_]*)=/gm;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      out.push(...sourceFiles(path));
    } else if (/\.[cm]?[tj]s$/.test(entry)) {
      out.push(path);
    }
  }
  return out;
}

function consumedEnvKeys(): string[] {
  const keys = new Set<string>();
  for (const file of sourceFiles(sourceRoot)) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(staticEnvReadPattern)) {
      keys.add(match[1]);
    }
  }
  return [...keys].sort();
}

function exampleEnvKeys(): string[] {
  const example = readFileSync(".env.example", "utf8");
  return [...example.matchAll(envExampleKeyPattern)].map((match) => match[1]).sort();
}

describe("environment configuration drift", () => {
  it("documents every statically consumed runtime environment variable in .env.example", () => {
    const documented = new Set(exampleEnvKeys());
    const missing = consumedEnvKeys().filter((key) => !documented.has(key));

    expect(missing).toEqual([]);
  });
});
