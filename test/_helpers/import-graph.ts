// Static import reachability over the test tree — pure rules.
//
// ── THE TRAP THIS ENCODES ───────────────────────────────────────────────────
//
// `src/generated/db.ts` reads `globalThis.__SPECFORGE_POOL__` ONCE, at module
// evaluation, and builds the drizzle singleton from whatever it finds. The
// pg-mem harness sets that global and only THEN imports `buildApp`
// (`test/_helpers/httpHarness.ts`) — the order is the mechanism.
//
// A test file that STATICALLY imports anything reaching `db.ts` evaluates it
// before any of its own code runs, so the singleton binds to the fallback DSN:
// `postgres://postgres:postgres@localhost:5432/postgres`. On a developer
// machine that DSN usually resolves, so every query then SUCCEEDS against the
// wrong database and the failure presents as "this column does not exist".
// One session lost roughly forty minutes to exactly that.
//
// A dynamic `await import(...)` inside a test body runs after the harness has
// bound the pool, which is why it is the fix rather than a style preference.
//
// ── WHY TYPE IMPORTS ARE EXCLUDED ───────────────────────────────────────────
//
// `import type { X } from "…"` is erased before the module ever loads, so it
// cannot trigger evaluation and cannot bind anything. Counting it would make
// the guard fire on files that are provably safe, and a guard with false
// positives gets exemptions until it means nothing.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * The filesystem this walker reads through. Injected so the rules can be run
 * against a synthetic tree — a walker that can only be exercised on the live
 * repo is a walker whose edge cases are never tested.
 */
export interface ModuleFs {
  read(file: string): string;
  isFile(path: string): boolean;
}

export const realModuleFs: ModuleFs = {
  read: (file) => readFileSync(file, "utf8"),
  isFile: (path) => existsSync(path) && statSync(path).isFile(),
};

/**
 * A runtime `import`/`export … from` — anything that causes the target module
 * to EVALUATE. `import type` and `export type` are excluded by the negative
 * lookahead; a side-effect-only `import "x"` is matched separately below.
 */
const RUNTIME_IMPORT = /^[ \t]*(?:import|export)\s+(?!type\s)(?:[\s\S]*?)\s*from\s*["']([^"']+)["']/gm;
const SIDE_EFFECT_IMPORT = /^[ \t]*import\s+["']([^"']+)["']/gm;

/** Resolve a relative specifier the way the TS/ESM build does (`.js` → `.ts`). */
export function resolveSpecifier(fromFile: string, specifier: string, fs: ModuleFs = realModuleFs): string | null {
  if (!specifier.startsWith(".")) return null;
  let target = resolve(dirname(fromFile), specifier);
  if (target.endsWith(".js")) target = `${target.slice(0, -3)}.ts`;
  if (fs.isFile(target)) return target;
  if (fs.isFile(`${target}.ts`)) return `${target}.ts`;
  const index = join(target, "index.ts");
  if (fs.isFile(index)) return index;
  return null;
}

/** Absolute paths this file evaluates at load time. */
export function runtimeImportsOf(file: string, fs: ModuleFs = realModuleFs): string[] {
  const text = fs.read(file);
  const specifiers = [
    ...[...text.matchAll(RUNTIME_IMPORT)].map((m) => m[1]),
    ...[...text.matchAll(SIDE_EFFECT_IMPORT)].map((m) => m[1]),
  ];
  return specifiers
    .map((specifier) => resolveSpecifier(file, specifier, fs))
    .filter((p): p is string => p !== null);
}

/**
 * The shortest static import chain from `entry` to `target`, or null when the
 * target is unreachable without a dynamic import. Breadth-first, so the chain
 * in the failure message is the shortest one — the one a reader can act on.
 */
export function staticImportChain(
  entry: string,
  target: string,
  root: string,
  fs: ModuleFs = realModuleFs,
): string[] | null {
  const seen = new Set<string>([entry]);
  const queue: Array<{ file: string; chain: string[] }> = [{ file: entry, chain: [relative(root, entry)] }];
  while (queue.length > 0) {
    const { file, chain } = queue.shift() as { file: string; chain: string[] };
    for (const dependency of runtimeImportsOf(file, fs)) {
      if (dependency === target) return [...chain, relative(root, target)];
      if (seen.has(dependency)) continue;
      seen.add(dependency);
      queue.push({ file: dependency, chain: [...chain, relative(root, dependency)] });
    }
  }
  return null;
}
