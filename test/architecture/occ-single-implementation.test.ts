// S2 architecture guard — exactly ONE implementation of the If-Match grammar.
//
// ResolveQuestion once parsed the header itself:
//
//   const expected = Number(raw.replace(/^W\//, "").replace(/"/g, "").trim());
//   if (Number.isInteger(expected) && expected !== version) throw ...
//
// That guard passed on NaN, so a malformed header skipped the check entirely
// while looking, in review, like it enforced one. Divergence is the defect: a
// second parser is a second grammar, and the weaker one wins silently.
//
// This test fails the build if any source file outside concurrency.ts reads the
// If-Match header directly.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const OWNER = join("src", "generated", "middleware", "concurrency.ts");

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, acc);
    else if (full.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

describe("optimistic concurrency has a single implementation", () => {
  const files = sourceFiles("src").filter((f) => f !== OWNER);

  it("no source file outside concurrency.ts reads the If-Match header", () => {
    const offenders = files.filter((f) => /headers\s*\[\s*["'`]if-match["'`]\s*\]/i.test(readFileSync(f, "utf8")));
    expect(offenders, `If-Match must be read only by ${OWNER}; parse it via readIfMatch()`).toEqual([]);
  });

  it("no source file outside concurrency.ts hand-rolls the ETag grammar", () => {
    // The weak-ETag prefix strip is the signature of a hand-rolled parser.
    const offenders = files.filter((f) => /replace\(\s*\/\^W\\\//.test(readFileSync(f, "utf8")));
    expect(offenders, `ETag parsing belongs to ${OWNER}`).toEqual([]);
  });

  it("no source file outside concurrency.ts writes the ETag response header", () => {
    const offenders = files.filter((f) => /\.header\(\s*["'`]ETag["'`]/i.test(readFileSync(f, "utf8")));
    expect(offenders, `emit ETags via writeETag() so the grammar stays in one place`).toEqual([]);
  });

  it("the helpers are actually wired — they were dead code with zero call sites", () => {
    // The regression this whole step exists to prevent: fully unit-tested
    // helpers that no request path ever calls.
    const callers = files.filter((f) => /\b(readIfMatch|ensureMatch|writeETag)\s*\(/.test(readFileSync(f, "utf8")));
    expect(callers.length, "concurrency helpers have no call sites in src/").toBeGreaterThan(0);
  });
});
