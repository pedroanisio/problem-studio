// Finding #5 of the drift-risk map: the pg-mem substitute, and the trap it sets.
//
// The compensating control for "pg-mem cannot express triggers, RLS, CHECK or
// FK" is the real-Postgres suite, and ADR-0031 put that back in CI. What that
// does not address is the OTHER direction of the same divergence: code that
// works against Postgres failing against pg-mem, sending an engineer after a
// phantom.
//
// The concrete mechanism is module evaluation order. `src/generated/db.ts`
// reads `globalThis.__SPECFORGE_POOL__` once, at load; `httpHarness.ts` sets
// that global and only then imports `buildApp`. A test that statically imports
// anything reaching `db.ts` evaluates it FIRST, the singleton binds to the
// fallback localhost DSN, and — on a developer machine where that DSN resolves
// — every query succeeds against the wrong database.
//
// The rule was written down in a memory note, which is the weakest possible
// form of a guard. Here it is mechanical.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { type ModuleFs, runtimeImportsOf, staticImportChain } from "../_helpers/import-graph.js";

const ROOT = process.cwd();
const DB_MODULE = resolve(ROOT, "src", "generated", "db.ts");
const HARNESS = join("test", "_helpers", "httpHarness.ts");

/**
 * Test files that bind the pool late and may therefore never bind it early.
 * Detected by USE, not by naming convention: a file that calls the harness is
 * the file that depends on the ordering.
 */
const HARNESS_ENTRYPOINTS = /\b(?:getRouteHarness|createPgMemHarness)\b/;

/**
 * Harness-using test files allowed to statically reach `db.ts` anyway.
 *
 * Empty, and it should stay that way: the fix is a dynamic `await import()`
 * inside the test body, which costs one keyword. An entry here must explain why
 * the binding order is safe for that file specifically — "it seemed fine" is
 * the reasoning that produced the forty-minute debugging session.
 */
const BINDING_ORDER_EXEMPT: Readonly<Record<string, string>> = {};

function testFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) testFiles(full, acc);
    else if (full.endsWith(".test.ts")) acc.push(full);
  }
  return acc;
}

function harnessUsers(): string[] {
  return testFiles("test")
    .filter((file) => HARNESS_ENTRYPOINTS.test(readFileSync(file, "utf8")))
    .map((file) => file.replaceAll("\\", "/"))
    .sort();
}

describe("the import-graph rules bite", () => {
  // A tiny synthetic tree, so each case proves ONE property of the walker
  // rather than "something in the repo changed".
  const FILES: Record<string, string> = {
    "/r/test/a.test.ts": 'import { x } from "../src/mid.js";\nimport type { T } from "../src/db.js";\n',
    "/r/src/mid.ts": 'import { db } from "./db.js";\n',
    "/r/src/db.ts": "export const db = 1;\n",
    "/r/test/clean.test.ts": 'const { x } = await import("../src/mid.js");\n',
    "/r/test/typeonly.test.ts": 'import type { T } from "../src/db.js";\n',
    "/r/test/sideeffect.test.ts": 'import "../src/mid.js";\n',
  };
  const fs: ModuleFs = {
    read: (p) => {
      const text = FILES[p.replaceAll("\\", "/")];
      if (text === undefined) throw new Error(`missing fixture ${p}`);
      return text;
    },
    isFile: (p) => FILES[p.replaceAll("\\", "/")] !== undefined,
  };
  const chain = (entry: string) => staticImportChain(entry, "/r/src/db.ts", "/r", fs);

  it("follows a static chain through an intermediate module", () => {
    expect(chain("/r/test/a.test.ts")).toEqual(["test/a.test.ts", "src/mid.ts", "src/db.ts"]);
  });

  it("does not follow a dynamic import — that is the fix, not a violation", () => {
    expect(chain("/r/test/clean.test.ts")).toBeNull();
  });

  it("does not count `import type`, which is erased before the module loads", () => {
    expect(chain("/r/test/typeonly.test.ts")).toBeNull();
  });

  it("counts a side-effect-only import, which evaluates the module", () => {
    expect(chain("/r/test/sideeffect.test.ts")).toEqual([
      "test/sideeffect.test.ts",
      "src/mid.ts",
      "src/db.ts",
    ]);
  });

  it("reads runtime imports and skips type-only ones", () => {
    expect(runtimeImportsOf("/r/test/a.test.ts", fs)).toEqual(["/r/src/mid.ts"]);
  });
});

describe("the pg-mem harness binds the pool before anything can read it", () => {
  it("sets __SPECFORGE_POOL__ before importing buildApp", () => {
    // The ordering the whole rule below exists to protect. If these two ever
    // swap, every harness test silently talks to a real localhost database.
    const source = readFileSync(HARNESS, "utf8");
    const binds = source.indexOf("__SPECFORGE_POOL__ = pool");
    const imports = source.indexOf('await import("../../src/generated/buildApp.js")');
    expect(binds, "harness must bind the injected pool").toBeGreaterThan(-1);
    expect(imports, "harness must import buildApp dynamically").toBeGreaterThan(-1);
    expect(binds, "the pool must be bound BEFORE buildApp is imported").toBeLessThan(imports);
  });

  it("never statically imports a module that reaches db.ts", () => {
    // The harness is in every harness test's import graph, so if IT reached
    // db.ts statically the rule below could never hold for anyone.
    expect(staticImportChain(resolve(ROOT, HARNESS), DB_MODULE, ROOT)).toBeNull();
  });
});

describe("no harness test binds the drizzle singleton early", () => {
  it("finds harness users to guard", () => {
    // A rule over a discovered set fails open when the set empties.
    expect(harnessUsers().length).toBeGreaterThanOrEqual(100);
  });

  it("no harness-using test statically reaches src/generated/db.ts", () => {
    const offenders = harnessUsers()
      .filter((file) => BINDING_ORDER_EXEMPT[file] === undefined)
      .map((file) => ({ file, chain: staticImportChain(resolve(ROOT, file), DB_MODULE, ROOT) }))
      .filter((row) => row.chain !== null)
      .map(
        (row) =>
          `${row.file} statically imports its way to src/generated/db.ts (${row.chain?.join(" → ")}), so the `
          + "drizzle singleton binds to the fallback localhost DSN before the harness can inject pg-mem. "
          + "Move the import into the test body (`await import(...)`).",
      );
    expect(offenders).toEqual([]);
  });

  it("carries no stale binding-order exemption", () => {
    const users = new Set(harnessUsers());
    const stale = Object.keys(BINDING_ORDER_EXEMPT).filter(
      (file) => !users.has(file) || staticImportChain(resolve(ROOT, file), DB_MODULE, ROOT) === null,
    );
    expect(stale, "an exemption that no longer applies widens the rule for free").toEqual([]);
  });

  it("requires a real reason for any exemption", () => {
    for (const [file, reason] of Object.entries(BINDING_ORDER_EXEMPT)) {
      expect(reason.length, `${file}: say why the binding order is safe here`).toBeGreaterThanOrEqual(60);
    }
  });
});

describe("the pg-mem substitute states what it cannot model", () => {
  it("keeps the divergence written where the harness is read", () => {
    // pg-mem models no triggers, no RLS, no FK and no CHECK. That is a
    // deliberate trade (route tests do not need referential integrity), and it
    // is only safe while the real-Postgres suites run — ADR-0031. The comment
    // is the pointer an engineer hits at the moment it matters, so it is pinned
    // rather than left to survive the next refactor by luck.
    const source = readFileSync(HARNESS, "utf8");
    expect(source).toMatch(/FK\/CHECK constraints are\s+\/\/ intentionally NOT modeled|intentionally NOT modeled/);
  });

  it("keeps the real-Postgres compensating control in place", () => {
    const proofs = readdirSync(join("test", "integration")).filter((f) => f.endsWith(".postgres.test.ts"));
    expect(proofs.length, "the suites that cover what pg-mem cannot express").toBeGreaterThanOrEqual(4);
    const ci = readFileSync(join(".github", "workflows", "ci.yml"), "utf8");
    expect(ci, "and they must run — ADR-0031 §2.1").toContain("REQUIRE_REAL_POSTGRES");
  });
});
