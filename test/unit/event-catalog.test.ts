// DRIFT GUARD for the mechanized outbox event catalog (doc-hygiene 2026-08-13
// rec #3). The catalog (src/application/events.ts) is the document of record
// for every event name the backend can enqueue; webhook consumers subscribe by
// these names. This test scans the ACTUAL emitter call sites in src/** and
// asserts the catalog and the emitters agree in BOTH directions — add an
// emitter without cataloging it (or vice versa) and CI fails, not a consumer.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { eventCatalog, STATIC_EVENTS } from "../../src/application/events.js";
import { ENTITIES } from "../../src/application/crud/entities.js";

const SRC_ROOT = path.resolve(__dirname, "../../src");

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(p));
    else if (entry.name.endsWith(".ts")) out.push(p);
  }
  return out;
}

/** Scan src/** for enqueueEvent call sites: literal names + entity-template suffixes. */
function scanEmitters(): { literals: Set<string>; templateSuffixes: Set<string> } {
  const literals = new Set<string>();
  const templateSuffixes = new Set<string>();
  for (const file of tsFiles(SRC_ROOT)) {
    const source = readFileSync(file, "utf8");
    for (const m of source.matchAll(/enqueueEvent\(\s*"([A-Za-z]+)"/g)) literals.add(m[1]!);
    for (const m of source.matchAll(/enqueueEvent\(\s*`\$\{entity\.name\}([A-Za-z]+)`/g)) templateSuffixes.add(m[1]!);
  }
  return { literals, templateSuffixes };
}

describe("outbox event catalog", () => {
  const catalog = eventCatalog();
  const names = new Set(Object.keys(catalog));
  const { literals, templateSuffixes } = scanEmitters();

  it("catalogs every literal event name emitted in src/**", () => {
    const missing = [...literals].filter((name) => !names.has(name));
    expect(missing, `emitted but not in catalog: ${missing.join(", ")}`).toEqual([]);
  });

  it("catalogs every entity-template expansion emitted in src/**", () => {
    expect([...templateSuffixes].sort()).toEqual(["Created", "Deleted", "Transitioned", "Updated"]);
    const missing: string[] = [];
    for (const entity of ENTITIES) {
      for (const suffix of ["Created", "Updated", "Deleted"]) {
        if (!names.has(`${entity.name}${suffix}`)) missing.push(`${entity.name}${suffix}`);
      }
      if (entity.lifecycleAudit && !names.has(`${entity.name}Transitioned`)) {
        missing.push(`${entity.name}Transitioned`);
      }
    }
    expect(missing, `template events not in catalog: ${missing.join(", ")}`).toEqual([]);
  });

  it("contains no phantom events (every catalog entry maps to a real emitter)", () => {
    const entityNames = new Set(ENTITIES.map((e) => e.name));
    const lifecycleEntityNames = new Set(ENTITIES.filter((e) => e.lifecycleAudit).map((e) => e.name));
    const phantoms = [...names].filter((name) => {
      if (literals.has(name)) return false;
      for (const suffix of ["Created", "Updated", "Deleted"]) {
        if (name.endsWith(suffix) && entityNames.has(name.slice(0, -suffix.length))) return false;
      }
      if (name.endsWith("Transitioned") && lifecycleEntityNames.has(name.slice(0, -"Transitioned".length))) return false;
      return true;
    });
    expect(phantoms, `in catalog but no emitter: ${phantoms.join(", ")}`).toEqual([]);
  });

  it("gives every event a non-empty description and keeps names sorted", () => {
    const keys = Object.keys(catalog);
    expect(keys).toEqual([...keys].sort());
    for (const [name, description] of Object.entries(catalog)) {
      expect(description, name).toBeTruthy();
      expect(typeof description).toBe("string");
    }
    // Spot-check the domain-semantic trio added by the gap closure.
    expect(names.has("WatchTriggered")).toBe(true);
    expect(names.has("ProblemVerdictChanged")).toBe(true);
    expect(names.has("ClaimTransitioned")).toBe(true);
    // STATIC_EVENTS is a subset of the catalog by construction.
    for (const name of Object.keys(STATIC_EVENTS)) expect(names.has(name), name).toBe(true);
  });
});
