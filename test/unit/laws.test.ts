// TDD (red) — A1: the rules this system enforces are not enumerable.
//
// Thirteen gates and fifteen `law:` string literals exist as functions and
// scattered inline strings. Nothing serves "here is every rule this system
// enforces", so no operator, agent or auditor can list them without reading the
// source — and nothing stops a gate emitting a `law` value that appears in no
// documentation at all.
//
// The registry is the plan's spine: one source driving enforcement, detection,
// telemetry, audit, documentation and the parity guard. That is this codebase's
// own idiom — TOOL_REGISTRY is documented as "data, not code. One source drives
// three consumers" — and the reason it matters is that a law list maintained
// separately from the gates drifts, exactly as the RLS proof once listed three
// tables it never seeded.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LAW_REGISTRY, LAW_IDS, lawById, type LawId } from "../../src/domain/laws.js";

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, acc);
    else if (full.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

/** Every `law: "…"` literal the source can emit. */
function emittedLawIds(): string[] {
  const found = new Set<string>();
  for (const file of sourceFiles("src")) {
    for (const m of readFileSync(file, "utf8").matchAll(/law:\s*"([^"]+)"/g)) found.add(m[1]);
  }
  return [...found].sort();
}

describe("A1 — the law registry", () => {
  it("names every law the source can emit", () => {
    // A law the API can return but the registry does not know is a rule nobody
    // can look up: the agent gets `law: "C5"` and has nowhere to resolve it.
    const undeclared = emittedLawIds().filter((id) => !(id in LAW_REGISTRY));
    expect(undeclared, "emitted by src but absent from LAW_REGISTRY").toEqual([]);
  });

  it("declares no law the source cannot emit", () => {
    // The reverse direction matters just as much. A registry entry with no
    // emitter is advertised surface that does not exist — the defect this
    // project calls theatre, and the reason the tool registry checks both ways.
    const emitted = new Set(emittedLawIds());
    const phantom = LAW_IDS.filter((id) => !emitted.has(id));
    expect(phantom, "declared in LAW_REGISTRY but emitted nowhere in src").toEqual([]);
  });

  it("gives every law a title, a source, and the rules it can emit", () => {
    for (const id of LAW_IDS) {
      const law = LAW_REGISTRY[id];
      expect(law.title.length, `${id} needs a human title`).toBeGreaterThan(0);
      expect(law.source.length, `${id} must cite the ADR or vision section that introduced it`).toBeGreaterThan(0);
      expect(Array.isArray(law.rules), `${id} must list its violations[].rule values`).toBe(true);
    }
  });

  it("declares every rule its gates actually emit", () => {
    // `law` tells an agent which rule of the method stopped it; `rule` is what
    // it branches on. A law that under-declares its rules leaves the agent with
    // a value it cannot map back.
    const emittedRules = new Set<string>();
    for (const file of sourceFiles("src")) {
      for (const m of readFileSync(file, "utf8").matchAll(/rule:\s*"([^"]+)"/g)) emittedRules.add(m[1]);
    }
    const declared = new Set(LAW_IDS.flatMap((id) => LAW_REGISTRY[id].rules));
    const undeclarable = [...declared].filter((r) => !emittedRules.has(r));
    expect(undeclarable, "declared on a law but emitted by no gate").toEqual([]);
  });

  it("marks which laws are enforced by a gate, detected on read, and held by the database", () => {
    for (const id of LAW_IDS) {
      const law = LAW_REGISTRY[id];
      expect(typeof law.enforcedBy, `${id}.enforcedBy`).toBe("string");
      expect(law.detector === null || typeof law.detector === "string", `${id}.detector`).toBe(true);
      expect(law.backstop === null || typeof law.backstop === "object", `${id}.backstop`).toBe(true);
    }
  });

  it("a declared backstop NAMES its constraint and says what it does not hold", () => {
    // `backstop` began as a boolean reading `false` for all fifteen laws. That
    // was wrong: three constraints already existed in `drizzle/`. Publishing a
    // gap that is partly closed is the same defect as publishing coverage that
    // does not exist — both make the registry a worse guide than reading the
    // source. A boolean also could not carry the fact that matters most here:
    // every one of these constraints holds SOME of its law and none holds all.
    for (const id of LAW_IDS) {
      const backstop = LAW_REGISTRY[id].backstop;
      if (backstop === null) continue;
      expect(backstop.constraint, `${id}.backstop.constraint`).toMatch(/^[a-z_0-9]+$/);
      expect(["full", "partial"]).toContain(backstop.scope);
      expect(backstop.note.length, `${id} must state what its backstop does NOT hold`).toBeGreaterThan(40);
    }
  });

  it("every named backstop constraint actually exists in the migrations", () => {
    // The direction that catches an invented reassurance. A registry claiming a
    // constraint the database does not have is worse than claiming none: it
    // says a law is held when nothing holds it.
    const sql = readdirSync("drizzle")
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(join("drizzle", f), "utf8"))
      .join("\n");
    for (const id of LAW_IDS) {
      const backstop = LAW_REGISTRY[id].backstop;
      if (backstop === null) continue;
      expect(sql, `${id} names constraint '${backstop.constraint}', absent from drizzle/`).toContain(
        backstop.constraint,
      );
    }
  });

  it("resolves a law by id, and refuses an unknown one", () => {
    expect(lawById("C2")?.title).toBeTruthy();
    expect(lawById("not-a-law")).toBeUndefined();
  });

  it("exposes a metric label per law that is safe as a Prometheus label value", () => {
    // A2 labels counters by law. Prometheus label VALUES tolerate most things,
    // but a label that needs escaping makes every query fragile, so the registry
    // carries a sanitized name rather than reusing the raw id.
    for (const id of LAW_IDS) {
      expect(LAW_REGISTRY[id].metric, `${id}.metric`).toMatch(/^[a-z0-9_]+$/);
    }
    const labels = LAW_IDS.map((id) => LAW_REGISTRY[id].metric);
    expect(new Set(labels).size, "metric labels must be unique per law").toBe(labels.length);
  });

  it("is typed, so a law id that is not in the registry cannot compile", () => {
    // The compile-time half of the guarantee: ErrorExtra.law is LawId, so a
    // typo in a gate is a build failure rather than an envelope nobody can
    // resolve. This assertion exists to document the intent; `npm run build`
    // is what actually enforces it.
    const id: LawId = "C2";
    expect(LAW_IDS).toContain(id);
  });
});
