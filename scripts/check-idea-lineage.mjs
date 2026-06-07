#!/usr/bin/env node
// Guard for the idea-lineage instance corpus (static/refs/*.ttl).
//
// Catches the classes of breakage seen while building the corpus, WITHOUT a full
// RDF parser (regex over the consistent Turtle style, like check-doc-drift.mjs):
//
//   1. STALE VERSION PIN  — owl:imports a versioned idea-lineage IRI
//                           (e.g. .../idea-lineage/2.0.0) instead of the base IRI,
//                           which breaks when the ontology version is bumped.
//   2. DANGLING TERM      — an il:Foo used in an instance but not defined in the
//                           idea-lineage ontology.
//   3. BAD CONNECTION TYPE— il:connectionType points at something that is not an
//                           il:ConnectionType individual (e.g. il:associatedWith).
//   4. BREAKTHROUGH-IN-NODE— a bc:BreakthroughEvent listed under il:hasNode instead
//                           of il:hasBreakthroughEvent.
//   5. GBO MIS-SLOTTED    — bc:hasPrimaryOperator / bc:hasSecondaryOperator points
//                           at a GBO (a generative operator must be CL:GEN, i.e.
//                           bc:hasGenerativeSource — BCP-VOCAB CL-6).
//   6. DANGLING LOCAL REF — an ex:Foo (the instance's own namespace) is referenced
//                           but never declared as a subject (e.g. a cognitive
//                           pattern used via hasCognitivePattern but never typed).
//                           Cross-instance prefixes (ap:, ram:, …) are NOT checked
//                           here — they resolve against imported instances.
//
// Exit 0 if clean, 1 on any violation.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const REFS = join(dirname(fileURLToPath(import.meta.url)), "..", "static", "refs");
// Layout-aware: corpus reorganized into schemas/ + instances/ + generated/.
// Fall back to the flat layout (everything in static/refs) when those dirs are absent.
const SCHEMA_DIR = existsSync(join(REFS, "schemas")) ? "schemas" : "";
const INSTANCE_DIRS = [existsSync(join(REFS, "instances")) ? "instances" : "", "generated"];
const ONTOLOGY = join(SCHEMA_DIR, "idea-lineage-v2.ttl");   // relative to REFS
const IDEA_LINEAGE_NS = "https://w3id.org/idea-lineage";

const read = (f) => readFileSync(join(REFS, f), "utf8");
const uniq = (a) => [...new Set(a)];

// --- the idea-lineage ontology: which local names (terms) does it define? ---
const onto = read(ONTOLOGY);
//   every subject declared with the default ":" prefix is a defined idea-lineage term
const definedTerms = new Set([...onto.matchAll(/(?:^|\n)\s*:([A-Za-z]\w*)\b/g)].map((m) => m[1]));
//   the closed set of connection-type individuals
const connectionTypes = new Set([...onto.matchAll(/:([A-Za-z]\w*)\s+a\s+:ConnectionType\b/g)].map((m) => m[1]));

// --- find instance files: *.ttl that owl:import the idea-lineage ontology ---
//     scanned in static/refs AND the generated/ bucket (script-authored instances)
const listTtl = (sub) => {
  const dir = sub ? join(REFS, sub) : REFS;
  let names = [];
  try { names = readdirSync(dir); } catch { names = []; }
  return names.filter((f) => f.endsWith(".ttl")).map((f) => (sub ? `${sub}/${f}` : f));
};
const instances = INSTANCE_DIRS.flatMap(listTtl)
  .filter((f) => f !== ONTOLOGY)
  .filter((f) => read(f).includes(`owl:imports`) && read(f).includes(IDEA_LINEAGE_NS));

let errors = 0;
const fail = (file, kind, detail) => {
  console.error(`  ✗ [${kind}] ${file}: ${detail}`);
  errors++;
};

for (const file of instances) {
  const t = read(file);

  // 1. stale version pin in owl:imports
  const importsBlock = (t.match(/owl:imports([\s\S]*?);/) || ["", ""])[1];
  for (const m of importsBlock.matchAll(/<https:\/\/w3id\.org\/idea-lineage\/([^>]+)>/g)) {
    fail(file, "STALE-PIN", `imports versioned <…/idea-lineage/${m[1]}>; use the base IRI <${IDEA_LINEAGE_NS}>`);
  }

  // 2. dangling il: terms
  for (const term of uniq([...t.matchAll(/\bil:([A-Za-z]\w*)/g)].map((m) => m[1]))) {
    if (!definedTerms.has(term)) fail(file, "DANGLING", `il:${term} is not defined in ${ONTOLOGY}`);
  }

  // 3. connectionType must be a real ConnectionType
  for (const term of uniq([...t.matchAll(/il:connectionType\s+il:([A-Za-z]\w*)/g)].map((m) => m[1]))) {
    if (!connectionTypes.has(term)) fail(file, "BAD-CONNTYPE", `il:connectionType il:${term} is not an il:ConnectionType`);
  }

  // 4. breakthroughs must be linked via hasBreakthroughEvent, never hasNode
  const breakthroughs = uniq([...t.matchAll(/\b(ex:[A-Za-z]\w*)\s+a\s+bc:BreakthroughEvent\b/g)].map((m) => m[1]));
  const hasNodeObjects = new Set(
    [...t.matchAll(/il:hasNode\b([\s\S]*?)\s*;/g)].flatMap((m) => [...m[1].matchAll(/ex:[A-Za-z]\w*/g)].map((x) => x[0])),
  );
  for (const b of breakthroughs) {
    if (hasNodeObjects.has(b)) fail(file, "BREAKTHROUGH-IN-NODE", `${b} is under il:hasNode; use il:hasBreakthroughEvent`);
  }

  // 5. a GBO must never be a primary or secondary operator (CL-6)
  for (const m of t.matchAll(/bc:has(Primary|Secondary)Operator\s+bc:(GBO_\d+)/g)) {
    fail(file, "GBO-MIS-SLOTTED", `bc:has${m[1]}Operator bc:${m[2]} — a GBO must be bc:hasGenerativeSource (CL-6)`);
  }

  // 6. every ex: term used must be declared as a subject in this file
  //    (subjects appear at line-start as "ex:Name "; objects appear mid-line)
  const declared = new Set([...t.matchAll(/^ex:([A-Za-z]\w*)\b/gm)].map((m) => m[1]));
  for (const term of uniq([...t.matchAll(/\bex:([A-Za-z]\w*)/g)].map((m) => m[1]))) {
    if (!declared.has(term)) fail(file, "DANGLING-LOCAL", `ex:${term} is referenced but never declared as a subject`);
  }
}

if (errors) {
  console.error(`\n[idea-lineage] ${errors} violation(s) across ${instances.length} instance(s). See above.`);
  process.exit(1);
}
console.log(`[idea-lineage] OK — ${instances.length} instances clean (${definedTerms.size} ontology terms, ${connectionTypes.size} connection types).`);
