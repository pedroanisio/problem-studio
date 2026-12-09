// Doc-drift guard — catches the class of doc rot the doc-hygiene audit found.
// Zero deps; run by CI (`npm run check:docs`) and locally.
//
// Checks, over README.md + docs/**/*.md:
//   1. Every referenced `drizzle/<name>.sql` migration file actually exists
//      (this is exactly what drifted: a renamed migration left a dangling ref).
//   2. Every relative link to a doc OR a source file (./x.md, ../x.ts,
//      ../scripts/x.py, optionally #anchor) resolves to a file on disk.
//   3. Public CRUD resource counts/lists match the live `ENTITIES` registry.
//   4. Every `package.json` script targeting a scripts/|src/|test/ file points
//      at a file that exists (dead scripts otherwise fail only on invocation).
//
// Checks 2 (source-file links) and 4 (script targets) close the two blind spots
// that let a `static/refs/*` reorg and a GraphQL-feature deletion ship dangling
// references past a `.md`-only guard.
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

/** Recursively collect every .ts under a dir (skips hidden + node_modules). */
function tsFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...tsFiles(p));
    else if (e.name.endsWith(".ts")) out.push(p);
  }
  return out;
}

/** Recursively collect every README.md under a dir (skips hidden + node_modules). */
function readmeFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "coverage") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...readmeFiles(p));
    else if (e.name === "README.md") out.push(p);
  }
  return out;
}

/**
 * Documents the guard reads. Deliberately broader than "README.md + docs/**":
 * `scripts/README.md` is the most command-dense doc in the repo and was
 * unguarded, which is exactly why its port and exit-code drift survived CI.
 * Every README.md in the tree is now covered.
 */
export function projectDocs(root) {
  const docs = new Set([
    path.join(root, "README.md"),
    // Doc-hygiene 2026-08-13 rec #2/#1: the changelog's links/refs and the
    // canonical spec + OWL-mapping docs were unguarded; only the two docs the
    // vocabulary endpoint serves had any drift check (the enum test). All of
    // static/refs/human-readable/ is now first-class guard input.
    path.join(root, "CHANGELOG.md"),
    ...mdFiles(path.join(root, "docs")),
    ...mdFiles(path.join(root, "static/refs/human-readable")),
    ...readmeFiles(root),
  ]);
  return [...docs].filter((f) => existsSync(f)).sort();
}

// Any `drizzle/<path>` reference — with OR without a `.sql` extension — must
// resolve to a real file or directory. (Extensionless refs like `drizzle/frame_core`
// previously slipped through a `.sql`-only pattern and shipped a dangling link.)
const DRIZZLE_RE = /drizzle\/([A-Za-z0-9._-]+)/g;
// Relative links to a doc OR a source file must resolve on disk. Restricting
// this to `.md` once let a whole class of drift through: when `static/refs/*`
// was reorganized and the GraphQL tooling was deleted, the dangling links to
// `static/refs/schemas/*.ts` and `scripts/*.py` were invisible to the guard.
// Source-file extensions are now first-class. (Linking to a generated /
// gitignored artifact is intentionally a failure — reference it as plain text.)
const LINK_RE = /\]\((\.{1,2}\/[^)\s#]+\.(?:md|mdx|ts|tsx|js|mjs|cjs|py|sh))(#[^)\s]*)?\)/g;
// A `package.json` script that invokes a file under scripts/|src/|test/ must
// point at a file that exists. Four dead scripts (serve:graphql, gen:dossier,
// build:dossier-fonts, check:idea-lineage) shipped pointing at deleted files
// and failed only on invocation. dist/ build artifacts and inline `node -e`
// payloads are deliberately not matched (they reference not-yet-built output).
const SCRIPT_TARGET_RE = /(?:scripts|src|test)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|mjs|cjs|py|sh)/g;
const ENTITY_RESOURCE_RE = /\bresource:\s*"([^"]+)"/g;
const README_RESOURCE_BLOCK_RE = /Resources \((\d+)\):([\s\S]*?)\.\nEach operation/;
const BACKTICKED_VALUE_RE = /`([^`]+)`/g;

export function extractCrudResources(entitiesSource) {
  return [...entitiesSource.matchAll(ENTITY_RESOURCE_RE)].map((match) => match[1]);
}

/**
 * Every `package.json` script that runs a file under scripts/|src/|test/ must
 * point at a file that exists. Pure: takes the scripts map and an existence
 * predicate so it is testable without touching the filesystem.
 */
export function checkScriptTargets(scripts, exists) {
  const problems = [];
  for (const [name, command] of Object.entries(scripts ?? {})) {
    for (const match of command.matchAll(SCRIPT_TARGET_RE)) {
      if (!exists(match[0])) {
        problems.push(`package.json: script '${name}' references missing file '${match[0]}'`);
      }
    }
  }
  return problems;
}

// `- "8086:8080"` or `- "127.0.0.1:8086:8080"` in a compose `ports:` list —
// capture the HOST port. The optional IPv4 bind address must not hide a port
// from this check: every published port in docker-compose.yml is loopback-bound.
const COMPOSE_PORT_RE = /^\s*-\s*["']?(?:\d{1,3}(?:\.\d{1,3}){3}:)?(\d+):(\d+)["']?\s*$/gm;
// A `http://localhost:NNNN` / `127.0.0.1:NNNN` the doc tells the reader to hit.
// Only URL form is *validated* — a bare number in prose is a mention, not an
// instruction, and validating those would flag every version string and count.
const DOC_URL_PORT_RE = /https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)/g;

/**
 * Ports of services OUTSIDE this compose stack that docs may legitimately point
 * at. Each entry must name the service and the repo it lives in — an unexplained
 * allowlist entry is how a guard quietly stops guarding.
 */
export const EXTERNAL_SERVICE_PORTS = {
  // KTree Studio's Vite dev server (sibling repo obsidian-zirconium-octagon-dagger),
  // referenced by docs/guides/howto-run-open-problem-session.md.
  5173: "Vite dev server — sibling repo KTree Studio",
};

/**
 * Ports a doc tells the reader to connect to must be real.
 *
 * Two directions, both of which shipped as drift:
 *   • a port published by docker-compose that NO doc mentions — the compose
 *     publish changed (8080:8080 -> 8086:8080 in 37b2b05) and every doc kept
 *     the old number;
 *   • a doc URL whose port is neither published, nor the dev-server port, nor a
 *     declared external service — an invented or stale endpoint.
 *
 * `devPort` is the in-process listen port (PORT, default 8080), legitimately
 * documented for `npm run dev` and never published by compose.
 *
 * The "is it documented?" direction counts a port as mentioned whether it appears
 * as a URL or as a bare number in prose: `5432` and `3030` are real published
 * ports that docs describe ("Postgres on 5432") rather than link to, and
 * demanding URL form for those would fail truthful documentation.
 *
 * Pure: takes text in, returns problems out.
 */
export function checkDocumentedPorts({ composeText, docs, devPort, externalPorts = EXTERNAL_SERVICE_PORTS }) {
  const problems = [];
  const publishedHostPorts = [...composeText.matchAll(COMPOSE_PORT_RE)].map((m) => m[1]);
  const allowed = new Set([...publishedHostPorts, String(devPort), ...Object.keys(externalPorts)]);

  for (const { file, text } of docs) {
    for (const m of text.matchAll(DOC_URL_PORT_RE)) {
      if (!allowed.has(m[1])) {
        problems.push(
          `${file}: documents http://localhost:${m[1]}, which is neither a docker-compose published port (${publishedHostPorts.join(", ")}), the dev port (${devPort}), nor a declared external service port (${Object.keys(externalPorts).join(", ") || "none"})`,
        );
      }
    }
  }

  const allDocText = docs.map((d) => d.text).join("\n");
  for (const hostPort of publishedHostPorts) {
    if (!new RegExp(`\\b${hostPort}\\b`).test(allDocText)) {
      problems.push(
        `docker-compose.yml publishes host port ${hostPort} but no checked doc mentions it (stale port docs)`,
      );
    }
  }

  return problems;
}

// A `path/to/file.ts:123` citation inside prose or a backticked span.
const LINE_CITATION_RE = /\b((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.(?:ts|tsx|js|mjs|cjs|py|sh|sql)):(\d+)\b/g;
// Prefixes a citation may omit, in resolution order.
const CITATION_PREFIXES = ["", "src/", "src/application/", "src/generated/"];

/**
 * A `file.ts:NNN` citation must point inside the file it names.
 *
 * `src/application/tenancy/routes.ts` grew 455 -> 1060 lines in 7074064 and
 * silently invalidated four citations in docs/product/product-features-and-tiering.md.
 * Line numbers cannot be verified for *meaning*, but they can be verified for
 * *existence* — a citation past EOF is unambiguously stale.
 *
 * Unresolvable paths are skipped rather than failed: docs legitimately cite
 * files in sibling repos and in node_modules. Prefer citing a symbol name over
 * a line number; this guard is the backstop, not the strategy.
 */
export function checkLineCitations({ docs, root }) {
  const problems = [];
  const lineCounts = new Map();

  for (const { file, text } of docs) {
    for (const m of text.matchAll(LINE_CITATION_RE)) {
      const [, citedPath, citedLine] = m;
      if (citedPath.includes("node_modules")) continue;

      let resolved;
      for (const prefix of CITATION_PREFIXES) {
        const candidate = path.join(root, prefix + citedPath);
        if (existsSync(candidate) && statSync(candidate).isFile()) {
          resolved = candidate;
          break;
        }
      }
      if (!resolved) continue; // unresolvable — out of this guard's reach

      if (!lineCounts.has(resolved)) {
        lineCounts.set(resolved, readFileSync(resolved, "utf8").split("\n").length);
      }
      const total = lineCounts.get(resolved);
      if (Number(citedLine) > total) {
        problems.push(
          `${file}: citation '${citedPath}:${citedLine}' points past end of file (${total} lines) — cite the symbol name instead`,
        );
      }
    }
  }

  return problems;
}

function sameOrderedList(left, right) {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/** Where the public CRUD resource inventory is documented (moved out of README.md, 2026-12-09). */
export const CRUD_INVENTORY_DOC = "docs/reference/http-api.md";

export function checkCrudResourceDocs({ inventoryText, reconciliationText, resources }) {
  const problems = [];
  const readmeBlock = inventoryText.match(README_RESOURCE_BLOCK_RE);
  if (!readmeBlock) {
    problems.push(`${CRUD_INVENTORY_DOC}: missing CRUD resource inventory block`);
  } else {
    const documentedCount = Number(readmeBlock[1]);
    const documentedResources = [...readmeBlock[2].matchAll(BACKTICKED_VALUE_RE)].map((match) => match[1]);
    if (documentedCount !== resources.length) {
      problems.push(`${CRUD_INVENTORY_DOC}: CRUD resource count is ${documentedCount}, expected ${resources.length}`);
    }
    if (!sameOrderedList(documentedResources, resources)) {
      problems.push(
        `${CRUD_INVENTORY_DOC}: CRUD resource list does not match src/application/crud/entities.ts (${documentedResources.length} documented, ${resources.length} expected)`,
      );
    }
  }

  const registryPhrase = `registry for all ${resources.length} entities`;
  if (!reconciliationText.includes(registryPhrase)) {
    problems.push(`docs/history/frame-core-reconciliation.md: missing '${registryPhrase}'`);
  }

  const routeCoveragePhrase = `5 verbs × ${resources.length} entities`;
  if (!reconciliationText.includes(routeCoveragePhrase)) {
    problems.push(`docs/history/frame-core-reconciliation.md: missing '${routeCoveragePhrase}'`);
  }

  return problems;
}

/**
 * The ADR registry, checked four ways (ADR-0034).
 *
 * It used to check ONE: that every ADR file has a link row in the docs index.
 * Indexed-ness is not identity, and an ADR number is an identity — it is how
 * every code comment, CHANGELOG entry and sibling ADR cites a decision. So the
 * three silent failures the index check cannot see are:
 *
 *   - TWO ADRs claiming the same NNNN. Nothing in the toolchain compared them,
 *     and it nearly shipped: two concurrent sessions both wrote an "ADR-0031",
 *     one about CI guards and one about execution provenance. Every existing
 *     citation of ADR-0031 would then have named two different decisions.
 *   - A file whose `title:` frontmatter names a DIFFERENT number than its
 *     filename. The filename is what a link resolves; the title is what a reader
 *     believes.
 *   - A citation — `ADR-0033` in a comment, a doc, a changelog line — pointing
 *     at a number no ADR file carries. A dangling reference to a decision that
 *     does not exist reads exactly like a reference to one that does.
 *
 * `citations` is optional so the rule stays usable on a subset of the corpus.
 */
export function checkAdrIndex({ adrFiles, indexText, citations = [] }) {
  const problems = [];
  const byNumber = new Map();

  for (const file of adrFiles) {
    const base = path.basename(file);
    if (!indexText.includes(`(./adr/${base})`)) {
      problems.push(`docs/README.md: ADR '${base}' is not indexed (expected a link './adr/${base}')`);
    }
    const numbered = /^(\d{4})-/.exec(base);
    if (!numbered) {
      problems.push(`docs/adr/${base}: filename does not start with a 4-digit ADR number`);
      continue;
    }
    byNumber.set(numbered[1], [...(byNumber.get(numbered[1]) ?? []), base]);
  }

  for (const [number, files] of [...byNumber.entries()].sort()) {
    if (files.length > 1) {
      problems.push(
        `docs/adr: ADR-${number} is claimed by ${files.length} files (${files.sort().join(", ")}) — ` +
          `an ADR number is how every citation names a decision, so two of them name the same thing.`,
      );
    }
  }

  const known = new Set(byNumber.keys());
  const seen = new Set();
  for (const { file, text } of citations) {
    for (const match of text.matchAll(/\bADR-(\d{4})\b/g)) {
      const number = match[1];
      seen.add(number);
      if (!known.has(number)) {
        problems.push(`${file}: cites ADR-${number}, which no file in docs/adr/ carries`);
        break;
      }
    }
  }

  return problems;
}

/**
 * An ADR's `title:` frontmatter must name the number in its own filename.
 * Separate from the index check because it reads the ADR bodies, which the
 * caller may not want to load.
 */
export function checkAdrTitles(adrs) {
  const problems = [];
  for (const { file, text } of adrs) {
    const base = path.basename(file);
    const numbered = /^(\d{4})-/.exec(base);
    if (!numbered) continue;
    const title = /^title:\s*["']?(.*?)["']?\s*$/m.exec(text)?.[1];
    if (title === undefined) {
      problems.push(`docs/adr/${base}: no 'title:' frontmatter, so its number is stated only by its filename`);
      continue;
    }
    const claimed = /\bADR-(\d{4})\b/.exec(title)?.[1];
    if (claimed === undefined) {
      problems.push(`docs/adr/${base}: title "${title}" names no ADR number`);
      continue;
    }
    if (claimed !== numbered[1]) {
      problems.push(
        `docs/adr/${base}: the filename says ADR-${numbered[1]} and the title says ADR-${claimed} — ` +
          `a link resolves the first and a reader believes the second.`,
      );
    }
  }
  return problems;
}

/**
 * The package.json version must have a matching `## [<version>]` heading in
 * CHANGELOG.md (Keep-a-Changelog sync check 3a; doc-hygiene rec #2). Catches
 * a version bump without a changelog entry and vice versa.
 */
export function checkChangelogVersion({ version, changelogText }) {
  const heading = new RegExp(`^## \\[${version.replaceAll(".", "\\.")}\\]`, "m");
  return heading.test(changelogText)
    ? []
    : [`CHANGELOG.md: no '## [${version}]' entry for package.json version ${version}`];
}

export function checkDocDrift(root = ROOT) {
  const docs = projectDocs(root);
  const problems = [];
  // Read each doc exactly once — both the per-doc loop and the corpus-level
  // checks below consume this map.
  const docTexts = docs.map((file) => ({ file, text: readFileSync(file, "utf8") }));

  for (const { file, text } of docTexts) {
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
      inventoryText: readFileSync(path.join(root, CRUD_INVENTORY_DOC), "utf8"),
      reconciliationText: readFileSync(path.join(root, "docs/history/frame-core-reconciliation.md"), "utf8"),
      resources,
    }),
  );

  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  problems.push(...checkScriptTargets(pkg.scripts, (rel) => existsSync(path.join(root, rel))));

  problems.push(
    ...checkAdrIndex({
      adrFiles: mdFiles(path.join(root, "docs/adr")),
      indexText: readFileSync(path.join(root, "docs/README.md"), "utf8"),
      citations: [...docTexts, ...tsFiles(path.join(root, "src")).map((file) => ({ file: path.relative(root, file), text: readFileSync(file, "utf8") }))],
    }),
  );
  problems.push(
    ...checkAdrTitles(
      mdFiles(path.join(root, "docs/adr")).map((file) => ({ file, text: readFileSync(file, "utf8") })),
    ),
  );
  const changelogPath = path.join(root, "CHANGELOG.md");
  if (existsSync(changelogPath)) {
    problems.push(...checkChangelogVersion({ version: pkg.version, changelogText: readFileSync(changelogPath, "utf8") }));
  }

  problems.push(
    ...checkDocumentedPorts({
      composeText: readFileSync(path.join(root, "docker-compose.yml"), "utf8"),
      docs: docTexts,
      devPort: "8080",
    }),
  );
  problems.push(...checkLineCitations({ docs: docTexts, root }));
  problems.push(...checkErrorStatusDocs(root));
  problems.push(...checkQuarantineTombstones(root));

  return { docs, problems };
}

/**
 * A quarantined doc must not also exist at the path it was retired from.
 *
 * `.doc-quarantine/` is written once, by a hygiene run, and then nothing ever
 * re-reads it. That is fine until a retirement is REVERSED: the 2026-08-13 run
 * retired `drift-risk-map.{md,svg}` as stale, the operator regenerated and
 * committed both at the root two days later, and the quarantine copies sat
 * there shadowing live tracked files with superseded content. Every other doc
 * guard passed throughout, because each individual file was internally fine.
 *
 * The rule is deliberately one-directional: a tombstone whose original is gone
 * is a correct retirement and says nothing. Only a tombstone whose original is
 * BACK is a contradiction, and that is what this reports.
 */
export function checkQuarantineTombstones(root = ROOT, quarantineDir = ".doc-quarantine") {
  const problems = [];
  const base = path.join(root, quarantineDir);
  if (!existsSync(base)) return problems;

  // Layout is `.doc-quarantine/<bucket>/<original path>`, so the original is
  // the path with the first two segments stripped.
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const relative = path.relative(base, full).split(path.sep);
      if (relative.length < 2) continue; // loose file in the bucket root
      const original = relative.slice(1).join("/");
      if (existsSync(path.join(root, original))) {
        problems.push(
          `${quarantineDir}/${relative.join("/")}: quarantined copy shadows '${original}', which exists again — ` +
            `the retirement was reversed, so delete the tombstone (see quarantine-summaries.md)`,
        );
      }
    }
  };
  walk(base);
  return problems;
}

/**
 * Documented HTTP status codes vs the ERROR_REGISTRY (the single source of
 * truth). The port guard already compared documented ports against
 * docker-compose; status codes had no such check, which is how `.env.example`
 * and the product-tiering doc both promised 503 for an unconfigured triple
 * store while the code returned 501.
 *
 * Two rules, both deliberately narrow — a status guard that cries wolf gets
 * suppressed, and a suppressed guard is worse than none:
 *
 *   1. TAXONOMY ROWS ONLY. A line that names both an `ER:*` code and that
 *      code's registry class (`ER:VAL` + `validation_failed`) is a taxonomy
 *      row; every 4xx/5xx number on it must be that class's status. Prose that
 *      merely mentions a code near a number ("the hard-FK path produces opaque
 *      500s ... `ER:REF` must be a domain-layer check") is not a status claim
 *      and is not checked here.
 *   2. DECLARED CONTEXTS. A line matching a context pattern ("the SPARQL routes
 *      then return NNN") must use the status of the class that context resolves
 *      to. This is the rule that catches a doc promising a status no class
 *      carries at all.
 */
export function errorStatusProblems({ file, text, registry, claimedStatusContexts = [] }) {
  const problems = [];

  for (const line of text.split("\n")) {
    for (const [className, row] of Object.entries(registry)) {
      if (!line.includes(row.code) || !line.includes(className)) continue;
      for (const match of line.matchAll(/(?<![\w.])([45]\d{2})(?![\w.])/g)) {
        const found = Number(match[1]);
        if (found !== row.status) {
          problems.push(
            `${file}: documents status ${found} for ${row.code} (${className}), whose registry status is ${row.status}`,
          );
        }
      }
    }
  }

  for (const context of claimedStatusContexts) {
    const expected = registry[context.errorClass].status;
    for (const line of text.split("\n")) {
      if (!context.pattern.test(line)) continue;
      for (const match of line.matchAll(/(?:returns?|respond(?:s|ing)? with|→)\s*(?:HTTP\s*)?([1-5]\d{2})\b/gi)) {
        const found = Number(match[1]);
        if (found !== expected) {
          problems.push(
            `${file}: documents status ${found} for ${context.errorClass}, which the registry defines as ${expected}`,
          );
        }
      }
    }
  }

  return problems;
}

/** Contexts whose documented status must match a specific registry class. */
const STATUS_CONTEXTS = [
  { pattern: /FUSEKI_URL|triple store|SPARQL|SHACL/i, errorClass: "not_implemented" },
];

export function checkErrorStatusDocs(root) {
  const registryText = readFileSync(path.join(root, "src/generated/errors.ts"), "utf8");
  const registry = Object.fromEntries(
    [...registryText.matchAll(/(\w+):\s*\{\s*code:\s*"(ER:[A-Z]+)",\s*status:\s*(\d+)/g)].map((m) => [
      m[1],
      { code: m[2], status: Number(m[3]) },
    ]),
  );

  const files = [...projectDocs(root), path.join(root, ".env.example")].filter((f) => existsSync(f));
  const problems = [];
  for (const file of files) {
    problems.push(
      ...errorStatusProblems({
        file: path.relative(root, file),
        text: readFileSync(file, "utf8"),
        registry,
        claimedStatusContexts: STATUS_CONTEXTS,
      }),
    );
  }
  return problems;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const { docs, problems } = checkDocDrift(process.cwd());
  if (problems.length) {
    console.error(`✗ doc-drift: ${problems.length} drift problem(s):`);
    for (const p of problems) console.error(`  • ${p}`);
    process.exit(1);
  }
  console.log(
    `✓ doc-drift: ${docs.length} docs checked — migration refs, doc/source links, CRUD resource docs, package.json script targets, documented ports, documented error status codes, source line citations, the ADR registry (index, number uniqueness, titles, citations), and the changelog/version sync all align.`,
  );
}
