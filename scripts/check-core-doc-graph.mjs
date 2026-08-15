// Core-document graph guard — the governing documents must reference each other,
// and the reference structure must make each of them reachable.
//
// Zero deps; run by CI (`npm run check:doc-graph`) and locally.
//
// WHY THIS EXISTS
//
// `check-doc-drift.mjs` proves every link that EXISTS resolves. It cannot see a
// link that was never written. That blind spot had a concrete cost: FRAME-VISION.md
// is a governing document — it decides design questions PURPOSE.md and CLAUDE.md
// defer to — and it sat with ZERO outbound markdown links and no link path from
// README.md or CLAUDE.md. An agent following references from the entry points
// never reached it, and made a design decision without it. Nothing was broken;
// nothing was linked either, and a guard that only validates existing links
// reports a perfectly healthy repository in that state.
//
// So the invariant here is structural, not referential:
//
//   1. No BROKEN edge — a core doc naming another must resolve (belt and braces
//      with check-doc-drift, kept local so this guard stands alone).
//   2. No SINK — every core doc links out to at least one other core doc.
//   3. No ORPHAN — every core doc is linked to by at least one other core doc.
//   4. STRONGLY CONNECTED — every core doc is reachable from every other by
//      following links. This is the real "they cross-reference each other":
//      (2) and (3) are satisfiable by two disjoint islands, and an island is
//      exactly how FRAME-VISION.md became unreachable.
//
// Strong connectivity is chosen deliberately over a heuristic: it is decidable,
// cheap, and total. The repository's own discipline — structure guarantees what
// is decidable, lints review what is not (FRAME-VISION.md §Order) — applies to
// its own documentation.
//
// PageRank is REPORTED, never asserted. The stationary distribution of a random
// reader over this graph says which documents the structure actually emphasises,
// which is worth seeing when it disagrees with intent. But a threshold on it
// would be an invented policy — a number with no derivation behind it — and this
// repository does not ship those (cf. the withheld agent trust score,
// FRAME-VISION.md §"Trust between agents must be derived"). Strong connectivity
// is the property that is true or false; the ranking is an observation.

import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

const SKIP_DIRS = new Set(["node_modules", "coverage", "dist", "backups", "_tmp", ".git"]);

/** Every tracked *.md in the repo, repo-relative, POSIX-separated. */
export function allDocs(dir = ROOT) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...allDocs(p));
    else if (e.name.endsWith(".md")) out.push(path.relative(ROOT, p).split(path.sep).join("/"));
  }
  return out;
}

/**
 * The governing set, per CLAUDE.md §"Document Relationships" plus the two
 * documents that table predates. `optional` entries are skipped when absent —
 * AGENTS.md is declared "when present" by that same table.
 */
export const CORE_DOCS = [
  { file: "README.md", role: "WHAT the project does (humans)" },
  { file: "CLAUDE.md", role: "HOW to build (AI agents + devs)" },
  { file: "PURPOSE.md", role: "WHY the project exists" },
  { file: "FRAME-VISION.md", role: "WHAT the system must become" },
  { file: "DISCLAIMER.md", role: "Epistemic integrity commitments" },
  { file: "CHANGELOG.md", role: "WHAT changed, and why" },
  { file: "docs/README.md", role: "Documentation index" },
  { file: "AGENTS.md", role: "Programmatic CLI reference", optional: true },
];

/**
 * Markdown links `[text](target)`, minus external URLs and anchors-only.
 *
 * Fenced code blocks are stripped first: CLAUDE.md documents the required
 * disclaimer stanza as a copy-paste template containing a literal
 * `<RELATIVE_PATH_TO_DISCLAIMER>`, which is an instruction to the reader, not a
 * link the file makes. Counting it produced a broken-link report against a file
 * that was correct.
 */
function outboundLinks(text) {
  const prose = text.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "");
  const targets = [];
  for (const m of prose.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const raw = m[1];
    if (/^(https?|mailto):/i.test(raw) || raw.startsWith("#")) continue;
    targets.push(raw.split("#")[0]);
  }
  return targets.filter(Boolean);
}

/** Resolve a link target found in `fromFile` to a repo-relative path. */
function resolveTarget(fromFile, target) {
  const abs = path.resolve(ROOT, path.dirname(fromFile), target);
  return path.relative(ROOT, abs).split(path.sep).join("/");
}

/**
 * Build the core-doc adjacency list. Returns { nodes, edges, broken } where
 * `edges` is a Map<file, Set<file>> restricted to core→core links.
 */
export function buildGraph(readFile = (f) => readFileSync(path.join(ROOT, f), "utf8")) {
  const nodes = CORE_DOCS.filter((d) => !d.optional || existsSync(path.join(ROOT, d.file))).map((d) => d.file);
  const present = new Set(nodes);
  const edges = new Map(nodes.map((n) => [n, new Set()]));
  const broken = [];

  for (const file of nodes) {
    for (const target of outboundLinks(readFile(file))) {
      const resolved = resolveTarget(file, target);
      if (!existsSync(path.join(ROOT, resolved))) {
        broken.push({ file, target, resolved });
        continue;
      }
      if (present.has(resolved) && resolved !== file) edges.get(file).add(resolved);
    }
  }
  return { nodes, edges, broken };
}

/** Nodes reachable from `start` by following edges (forward or reversed). */
function reachable(nodes, edges, start, reversed = false) {
  const adjacency = new Map(nodes.map((n) => [n, new Set()]));
  for (const [from, tos] of edges) {
    for (const to of tos) adjacency.get(reversed ? to : from).add(reversed ? from : to);
  }
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    for (const next of adjacency.get(stack.pop()) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen;
}

/**
 * PageRank over the core graph (damping 0.85). A sink would trap the walk, so
 * its rank is redistributed uniformly — the standard treatment, and moot once
 * the no-sink rule holds.
 */
export function pageRank(nodes, edges, { damping = 0.85, iterations = 100 } = {}) {
  const n = nodes.length;
  if (n === 0) return new Map();
  let rank = new Map(nodes.map((node) => [node, 1 / n]));

  for (let i = 0; i < iterations; i++) {
    const next = new Map(nodes.map((node) => [node, (1 - damping) / n]));
    let sinkMass = 0;
    for (const node of nodes) {
      const outs = edges.get(node);
      if (outs.size === 0) {
        sinkMass += rank.get(node);
        continue;
      }
      const share = (damping * rank.get(node)) / outs.size;
      for (const to of outs) next.set(to, next.get(to) + share);
    }
    if (sinkMass > 0) {
      for (const node of nodes) next.set(node, next.get(node) + (damping * sinkMass) / n);
    }
    rank = next;
  }
  return rank;
}

/** All structural problems, as printable strings. */
export function checkCoreDocGraph(graph = buildGraph()) {
  const { nodes, edges, broken } = graph;
  const problems = [];

  for (const b of broken) {
    problems.push(`${b.file}: broken link '${b.target}' (resolves to ${b.resolved}, which does not exist)`);
  }

  const inbound = new Map(nodes.map((n) => [n, 0]));
  for (const [, tos] of edges) for (const to of tos) inbound.set(to, inbound.get(to) + 1);

  for (const node of nodes) {
    if (edges.get(node).size === 0) {
      problems.push(`${node}: SINK — links to no other core document, so nothing can be reached from it`);
    }
    if (inbound.get(node) === 0) {
      problems.push(`${node}: ORPHAN — no other core document links to it, so a reader following links never arrives`);
    }
  }

  // Strong connectivity: from an arbitrary root, every node must be reachable
  // forwards AND backwards. Cheaper than Tarjan and reports the same fact.
  if (nodes.length > 1) {
    const root = nodes[0];
    for (const [label, reversed] of [
      ["cannot be reached from", false],
      ["cannot reach", true],
    ]) {
      const seen = reachable(nodes, edges, root, reversed);
      const missing = nodes.filter((n) => !seen.has(n));
      if (missing.length) {
        problems.push(`not strongly connected: ${missing.join(", ")} ${label} ${root}`);
      }
    }
  }
  return problems;
}

/**
 * PageRank over EVERY doc in the repository, so the core documents can be ranked
 * against the corpus that cites them.
 *
 * The core-only graph is deliberately complete — each governing document links to
 * every other — and PageRank over a complete graph is UNIFORM by symmetry. That is
 * a fact about K-n, not a finding about the docs, so ranking the core set against
 * itself measures nothing. Ranking it inside the full corpus does: it says how much
 * of the repository's own writing actually points at each governing document.
 */
export function corpusRank() {
  const nodes = allDocs();
  const present = new Set(nodes);
  const edges = new Map(nodes.map((n) => [n, new Set()]));
  for (const file of nodes) {
    for (const target of outboundLinks(readFileSync(path.join(ROOT, file), "utf8"))) {
      const resolved = resolveTarget(file, target);
      if (present.has(resolved) && resolved !== file) edges.get(file).add(resolved);
    }
  }
  return { nodes, edges, ranks: pageRank(nodes, edges) };
}

function main() {
  const graph = buildGraph();
  const problems = checkCoreDocGraph(graph);
  const ranks = pageRank(graph.nodes, graph.edges);

  const rows = [...ranks.entries()].sort((a, b) => b[1] - a[1]);
  const width = Math.max(...graph.nodes.map((n) => n.length));
  console.log(`[core-doc-graph] ${graph.nodes.length} core documents — core-only graph:`);
  for (const [file, rank] of rows) {
    const outs = graph.edges.get(file).size;
    const ins = [...graph.edges.values()].filter((s) => s.has(file)).length;
    console.log(`  ${file.padEnd(width)}  ${(rank * 100).toFixed(1).padStart(5)}%   ${ins} in / ${outs} out`);
  }
  const complete = graph.nodes.every((n) => graph.edges.get(n).size === graph.nodes.length - 1);
  if (complete) {
    console.log("  (complete digraph — PageRank is uniform by symmetry, so it ranks nothing here)");
  }

  const corpus = corpusRank();
  const ordered = [...corpus.ranks.entries()].sort((a, b) => b[1] - a[1]);
  const position = new Map(ordered.map(([file], i) => [file, i + 1]));
  console.log(`\n[core-doc-graph] PageRank across all ${corpus.nodes.length} docs — where the core set lands:`);
  for (const file of graph.nodes.slice().sort((a, b) => corpus.ranks.get(b) - corpus.ranks.get(a))) {
    const ins = [...corpus.edges.values()].filter((s) => s.has(file)).length;
    console.log(
      `  #${String(position.get(file)).padStart(2)}  ${file.padEnd(width)}  ` +
        `${(corpus.ranks.get(file) * 100).toFixed(2).padStart(5)}%   ${ins} inbound`,
    );
  }
  const top = ordered.slice(0, 5).map(([f]) => f);
  console.log(`  corpus top 5: ${top.join(" · ")}`);

  if (problems.length) {
    console.error(`\n✗ core-doc-graph: ${problems.length} structural problem(s):`);
    for (const p of problems) console.error(`  • ${p}`);
    process.exit(1);
  }
  console.log("\n✓ core-doc-graph: no sinks, no orphans, strongly connected — every core document reaches every other.");
}

if (process.argv[1] && import.meta.url === `file://${path.resolve(process.argv[1])}`) main();
