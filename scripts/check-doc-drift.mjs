// Doc-drift guard — catches the class of doc rot the doc-hygiene audit found.
// Zero deps; run by CI (`npm run check:docs`) and locally.
//
// Checks, over README.md + docs/**/*.md:
//   1. Every referenced `drizzle/<name>.sql` migration file actually exists
//      (this is exactly what drifted: a renamed migration left a dangling ref).
//   2. Every relative markdown link to another doc (./x.md, ../x.md, optionally
//      #anchor) resolves to a file on disk.
//   3. Public CRUD resource counts/lists match the live `ENTITIES` registry.
//
// Cheap, deterministic, and it fails the build on a broken ref or stale public
// CRUD inventory.

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

function projectDocs(root) {
  return [path.join(root, "README.md"), ...mdFiles(path.join(root, "docs"))].filter((f) => existsSync(f));
}

// Any `drizzle/<path>` reference — with OR without a `.sql` extension — must
// resolve to a real file or directory. (Extensionless refs like `drizzle/frame_core`
// previously slipped through a `.sql`-only pattern and shipped a dangling link.)
const DRIZZLE_RE = /drizzle\/([A-Za-z0-9._-]+)/g;
const LINK_RE = /\]\((\.{1,2}\/[^)\s#]+\.md)(#[^)\s]*)?\)/g;
const ENTITY_RESOURCE_RE = /\bresource:\s*"([^"]+)"/g;
const README_RESOURCE_BLOCK_RE = /Resources \((\d+)\):([\s\S]*?)\.\nEach operation/;
const BACKTICKED_VALUE_RE = /`([^`]+)`/g;

export function extractCrudResources(entitiesSource) {
  return [...entitiesSource.matchAll(ENTITY_RESOURCE_RE)].map((match) => match[1]);
}

function sameOrderedList(left, right) {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

export function checkCrudResourceDocs({ readmeText, reconciliationText, resources }) {
  const problems = [];
  const readmeBlock = readmeText.match(README_RESOURCE_BLOCK_RE);
  if (!readmeBlock) {
    problems.push("README.md: missing CRUD resource inventory block");
  } else {
    const documentedCount = Number(readmeBlock[1]);
    const documentedResources = [...readmeBlock[2].matchAll(BACKTICKED_VALUE_RE)].map((match) => match[1]);
    if (documentedCount !== resources.length) {
      problems.push(`README.md: CRUD resource count is ${documentedCount}, expected ${resources.length}`);
    }
    if (!sameOrderedList(documentedResources, resources)) {
      problems.push(
        `README.md: CRUD resource list does not match src/application/crud/entities.ts (${documentedResources.length} documented, ${resources.length} expected)`,
      );
    }
  }

  const registryPhrase = `registry for all ${resources.length} entities`;
  if (!reconciliationText.includes(registryPhrase)) {
    problems.push(`docs/frame-core-reconciliation.md: missing '${registryPhrase}'`);
  }

  const routeCoveragePhrase = `5 verbs × ${resources.length} entities`;
  if (!reconciliationText.includes(routeCoveragePhrase)) {
    problems.push(`docs/frame-core-reconciliation.md: missing '${routeCoveragePhrase}'`);
  }

  return problems;
}

export function checkDocDrift(root = ROOT) {
  const docs = projectDocs(root);
  const problems = [];

  for (const file of docs) {
    const text = readFileSync(file, "utf8");
    const dir = path.dirname(file);

    for (const m of text.matchAll(DRIZZLE_RE)) {
      if (text[m.index + m[0].length] === "*") continue; // glob, e.g. drizzle/0000_*.sql
      const rel = `drizzle/${m[1]}`;
      if (!existsSync(path.join(root, rel))) {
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

  const resources = extractCrudResources(readFileSync(path.join(root, "src/application/crud/entities.ts"), "utf8"));
  problems.push(
    ...checkCrudResourceDocs({
      readmeText: readFileSync(path.join(root, "README.md"), "utf8"),
      reconciliationText: readFileSync(path.join(root, "docs/frame-core-reconciliation.md"), "utf8"),
      resources,
    }),
  );

  return { docs, problems };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const { docs, problems } = checkDocDrift(process.cwd());
  if (problems.length) {
    console.error(`✗ doc-drift: ${problems.length} drift problem(s):`);
    for (const p of problems) console.error(`  • ${p}`);
    process.exit(1);
  }
  console.log(`✓ doc-drift: ${docs.length} docs checked, all migration refs, doc links, and CRUD resource docs align.`);
}
