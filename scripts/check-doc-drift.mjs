// Doc-drift guard — catches the class of doc rot the doc-hygiene audit found.
// Zero deps; run by CI (`npm run check:docs`) and locally.
//
// Checks, over README.md + docs/**/*.md:
//   1. Every referenced `drizzle/<name>.sql` migration file actually exists
//      (this is exactly what drifted: a renamed migration left a dangling ref).
//   2. Every relative markdown link to another doc (./x.md, ../x.md, optionally
//      #anchor) resolves to a file on disk.
//
// It does NOT judge prose accuracy — only that the structural references docs
// make are real. Cheap, deterministic, and it fails the build on a broken ref.

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

/** Recursively collect *.md under a dir. */
function mdFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...mdFiles(p));
    else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
}

const docs = ["README.md", ...mdFiles(path.join(ROOT, "docs"))].filter((f) => existsSync(f));
const problems = [];

// Any `drizzle/<path>` reference — with OR without a `.sql` extension — must
// resolve to a real file or directory. (Extensionless refs like `drizzle/frame_core`
// previously slipped through a `.sql`-only pattern and shipped a dangling link.)
const DRIZZLE_RE = /drizzle\/([A-Za-z0-9._-]+)/g;
const LINK_RE = /\]\((\.{1,2}\/[^)\s#]+\.md)(#[^)\s]*)?\)/g;

for (const file of docs) {
  const text = readFileSync(file, "utf8");
  const dir = path.dirname(file);

  for (const m of text.matchAll(DRIZZLE_RE)) {
    if (text[m.index + m[0].length] === "*") continue; // glob, e.g. drizzle/0000_*.sql
    const rel = `drizzle/${m[1]}`;
    if (!existsSync(path.join(ROOT, rel))) {
      problems.push(`${file}: references missing drizzle path '${rel}'`);
    }
  }
  for (const m of text.matchAll(LINK_RE)) {
    const target = path.resolve(dir, m[1]);
    if (!existsSync(target) || !statSync(target).isFile()) {
      problems.push(`${file}: broken doc link '${m[1]}'`);
    }
  }
}

if (problems.length) {
  console.error(`✗ doc-drift: ${problems.length} broken reference(s):`);
  for (const p of problems) console.error(`  • ${p}`);
  process.exit(1);
}
console.log(`✓ doc-drift: ${docs.length} docs checked, all migration refs and doc links resolve.`);
