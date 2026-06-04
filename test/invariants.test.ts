// SPECFORGE:GENERATED — invariants compiled from behavior.invariants.
// Each test fuzzes the predicate over the paths it reads and asserts the
// rule is non-degenerate (has both witnesses and counterexamples). Parse
// failures surface as failing tests, never as silent passes.
import { describe, it, expect } from "vitest";

// --- begin embedded invariant runtime (deterministic fuzzer) ---
type FuzzReport =
  | { status: "non_degenerate"; witness: Record<string, unknown>; counterexample: Record<string, unknown>; detail: string }
  | { status: "tautology"; witness: Record<string, unknown>; counterexample: undefined; detail: string }
  | { status: "contradiction"; witness: undefined; counterexample: Record<string, unknown>; detail: string }
  | { status: "predicate_threw"; witness: undefined; counterexample: undefined; detail: string };

function __mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function __sampleValue(rng: () => number): unknown {
  const r = rng();
  if (r < 0.18) return Math.floor(rng() * 21) - 10; // small int
  if (r < 0.36) return rng() * 100 - 50;            // float
  if (r < 0.46) return rng() < 0.5;                 // boolean
  if (r < 0.56) return ["alpha", "beta", "gamma", "", "x"][Math.floor(rng() * 5)];
  if (r < 0.66) return null;
  if (r < 0.76) return undefined;
  if (r < 0.86) return Math.floor(rng() * 1_000_000_000); // larger int
  return [];
}

// RC8: real array of small objects, used for comprehension receivers.
// Comprehension lowering produces calls to __listAll/__listExists/etc.,
// which require the receiver to be an actual JS Array; otherwise the
// "non-list → vacuously true/false" fallback fires and the predicate
// becomes a tautology/contradiction.
function __sampleArrayOfObjects(rng: () => number): Record<string, unknown>[] {
  const len = Math.floor(rng() * 4); // 0-3 elements
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < len; i++) out.push(__sampleObject(rng));
  return out;
}

// N6-2 (rc6): the fuzzer accepts a per-root hints map keyed by field
// name. When a hinted field is sampled the fuzzer biases (probability
// 0.5) toward an allowed value drawn from the hint set; the other half
// of the time it falls through to the default distribution so the
// fuzzer still finds witnesses outside the enum (a tautology on the
// hinted set is still a real tautology).
//
// RC8 follow-up: fields with plural-looking names (e.g. `bom_lines`,
// `scopes`, `interiors`) are likely list-valued. Heuristically sample
// real arrays for those so list comprehensions can range over actual
// elements. The heuristic is the same one the spec author would use to
// name the field; it produces a real array ~50% of the time so the
// fuzzer also exercises non-list values (testing the comprehension's
// degenerate-receiver fallback).
function __looksPlural(name: string): boolean {
  if (name === "scopes" || name.endsWith("_ids") || name.endsWith("_codes")) return true;
  if (name.endsWith("s") && !name.endsWith("ss") && !name.endsWith("us") && !name.endsWith("is")) return true;
  if (name.endsWith("_lines") || name.endsWith("_items") || name.endsWith("_events")) return true;
  return false;
}

// RC8: identifier-shaped fields (`*_code`, `*_id`, `*_key`, `variant`)
// should sample from a small finite domain so list comprehensions over
// arrays of objects can hit BOTH unique and duplicate cases. Without
// this, two random Proxies almost always differ on these fields and a
// "uniqueness" invariant degenerates to tautology.
function __looksIdentifierLike(name: string): boolean {
  return (
    name === "id" ||
    name === "uid" ||
    name === "variant" ||
    name.endsWith("_code") ||
    name.endsWith("_id") ||
    name.endsWith("_key") ||
    /(?:^|[a-z0-9])Id$/.test(name) ||
    /(?:^|[a-z0-9])Uid$/.test(name) ||
    /(?:^|[a-z0-9])Code$/.test(name) ||
    /(?:^|[a-z0-9])Key$/.test(name)
  );
}

function __sampleIdentifier(rng: () => number): unknown {
  // Small finite domain — 4 ids + null + undefined + empty — so two
  // random samples have ~14% chance of collision but rules that
  // require non-null also see counterexamples.
  const r = rng();
  if (r < 0.20) return "id_a";
  if (r < 0.40) return "id_b";
  if (r < 0.60) return "id_c";
  if (r < 0.80) return "id_d";
  if (r < 0.90) return null;
  if (r < 0.95) return undefined;
  return "";
}

function __sampleObject(rng: () => number, hintsForRoot?: Record<string, string[]>): Record<string, unknown> {
  const cache = new Map<string, unknown>();
  const sample = (prop: string): unknown => {
    const hint = hintsForRoot ? hintsForRoot[prop] : undefined;
    if (hint && hint.length > 0 && rng() < 0.5) {
      return hint[Math.floor(rng() * hint.length)];
    }
    if (__looksPlural(prop) && rng() < 0.5) {
      return __sampleArrayOfObjects(rng);
    }
    if (__looksIdentifierLike(prop)) {
      return __sampleIdentifier(rng);
    }
    // RC8: bias toward nested objects on names that look like
    // composite-typed fields (quantities, metadata, details, address,
    // *_block). Without this bias, self.quantities.x would be undefined
    // ~75% of the time and quantitative invariants degenerate.
    const looksComposite =
      prop === "quantities" || prop === "metadata" || prop === "details" ||
      prop === "address" || prop === "config" || prop === "settings" ||
      prop.endsWith("_block") || prop.endsWith("_dimensions");
    if (looksComposite) return __sampleObject(rng);
    return rng() < 0.4 ? __sampleObject(rng) : __sampleValue(rng);
  };
  return new Proxy({}, {
    get(_t, prop): unknown {
      if (typeof prop === "symbol") return undefined;
      if (cache.has(prop)) return cache.get(prop);
      const v = sample(prop);
      cache.set(prop, v);
      return v;
    },
    has(_t, prop): boolean {
      if (typeof prop === "symbol") return false;
      if (!cache.has(prop)) cache.set(prop, sample(prop));
      return cache.get(prop) !== undefined;
    },
  });
}

function __invariantFuzz(
  predicate: (ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>) => boolean,
  roots: string[],
  expression: string,
  enforcementEscape: string | null,
  hints?: Record<string, string[]> | null,
): FuzzReport {
  const TRIALS = 256;
  const rng = __mulberry32(0xC0FFEE ^ expression.length);
  // Group hints by root: "sku.status" → { sku: { status: [...] } }.
  const hintsByRoot: Record<string, Record<string, string[]>> = {};
  if (hints) {
    for (const key of Object.keys(hints)) {
      const dot = key.indexOf(".");
      if (dot <= 0) continue;
      const root = key.slice(0, dot);
      const field = key.slice(dot + 1);
      if (!hintsByRoot[root]) hintsByRoot[root] = {};
      hintsByRoot[root][field] = hints[key]!;
    }
  }
  // RC8 CEL extension: if the expression mentions `old(`, the predicate
  // expects an oldCtx companion. We vary across trials between
  // (a) oldCtx=undefined (fresh row create — old(...) returns undefined)
  // and (b) oldCtx populated with a parallel sampled shape. This lets
  // transition guards like `old(self) == null` produce both witness
  // and counterexample over the trial budget.
  const usesOld = expression.includes("old(");
  let witness: Record<string, unknown> | undefined;
  let counterexample: Record<string, unknown> | undefined;
  let threw: string | null = null;
  for (let i = 0; i < TRIALS && (!witness || !counterexample); i++) {
    const ctx: Record<string, unknown> = {};
    for (const r of roots) ctx[r] = __sampleObject(rng, hintsByRoot[r]);
    let oldCtx: Record<string, unknown> | undefined = undefined;
    if (usesOld) {
      // Roughly half the trials get a populated oldCtx; the other half
      // pass undefined. This guarantees both `old(self) == null` and
      // `old(self) != null` cases get sampled.
      if (rng() < 0.5) {
        const o: Record<string, unknown> = {};
        for (const r of roots) o[r] = __sampleObject(rng, hintsByRoot[r]);
        oldCtx = o;
      }
    }
    let result: boolean;
    try {
      result = predicate(ctx, oldCtx);
    } catch (err) {
      threw = err instanceof Error ? err.message : String(err);
      continue;
    }
    if (result === true && !witness) witness = ctx;
    if (result === false && !counterexample) counterexample = ctx;
  }
  const tag = enforcementEscape ? " (enforcement_escape: " + enforcementEscape + ")" : "";
  if (witness && counterexample) {
    return { status: "non_degenerate", witness, counterexample, detail: "rule has witnesses and counterexamples" + tag };
  }
  if (witness && !counterexample) {
    return { status: "tautology", witness, counterexample: undefined, detail: "rule evaluates true on every fuzzed input" + tag };
  }
  if (!witness && counterexample) {
    return { status: "contradiction", witness: undefined, counterexample, detail: "rule evaluates false on every fuzzed input" + tag };
  }
  return { status: "predicate_threw", witness: undefined, counterexample: undefined, detail: "predicate threw on every fuzzed input: " + (threw || "unknown") };
}
// --- end embedded invariant runtime ---

describe("declared invariants", () => {
  it("ClaimBelongsToProblem", () => {
    const predicate = new Function("ctx", "oldCtx", "\nfunction __get(o, k) { return (o == null) ? undefined : o[k]; }\nfunction __has(root, segs) {\n  let cur = root;\n  for (const s of segs) {\n    if (cur == null || typeof cur !== \"object\" || !(s in cur)) return false;\n    cur = cur[s];\n  }\n  return cur !== undefined;\n}\nfunction __in(elem, col) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === \"object\") return elem in col; return false; }\nfunction __size(x) { if (x == null) return 0; if (typeof x === \"string\" || Array.isArray(x)) return x.length; if (typeof x === \"object\") return Object.keys(x).length; return 0; }\nfunction __contains(recv, t) {\n  if (typeof recv === \"string\") return typeof t === \"string\" && recv.includes(t);\n  if (Array.isArray(recv)) return recv.includes(t);\n  if (recv && typeof recv === \"object\") return t in recv;\n  return false;\n}\nfunction __startsWith(s, t) { return typeof s === \"string\" && typeof t === \"string\" && s.startsWith(t); }\nfunction __endsWith(s, t) { return typeof s === \"string\" && typeof t === \"string\" && s.endsWith(t); }\nfunction __matches(s, re) {\n  if (typeof s !== \"string\" || typeof re !== \"string\") return false;\n  try { return new RegExp(re).test(s); } catch { return false; }\n}\nfunction __strLower(s) { return typeof s === \"string\" ? s.toLowerCase() : s; }\nfunction __strUpper(s) { return typeof s === \"string\" ? s.toUpperCase() : s; }\nfunction __listAll(xs, pred) {\n  if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true\n  for (const x of xs) { if (!pred(x)) return false; }\n  return true;\n}\nfunction __listExists(xs, pred) {\n  if (!Array.isArray(xs)) return false;\n  for (const x of xs) { if (pred(x)) return true; }\n  return false;\n}\nfunction __listExistsOne(xs, pred) {\n  if (!Array.isArray(xs)) return false;\n  let count = 0;\n  for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }\n  return count === 1;\n}\nfunction __listFilter(xs, pred) {\n  if (!Array.isArray(xs)) return [];\n  return xs.filter(pred);\n}\nfunction __listMap(xs, fn) {\n  if (!Array.isArray(xs)) return [];\n  return xs.map(fn);\n}\nreturn Boolean((__get(ctx[\"claim\"], \"problemId\") !== null));\n") as (ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>) => boolean;
    const report = __invariantFuzz(predicate, ["claim"], "claim.problemId != null", null, null);
    if (report.status !== "non_degenerate") {
      throw new Error("invariant " + "ClaimBelongsToProblem" + " is " + report.status + ": " + report.detail);
    }
    expect(report.witness).toBeDefined();
    expect(report.counterexample).toBeDefined();
  });
  it("NoSelfSupersession", () => {
    const predicate = new Function("ctx", "oldCtx", "\nfunction __get(o, k) { return (o == null) ? undefined : o[k]; }\nfunction __has(root, segs) {\n  let cur = root;\n  for (const s of segs) {\n    if (cur == null || typeof cur !== \"object\" || !(s in cur)) return false;\n    cur = cur[s];\n  }\n  return cur !== undefined;\n}\nfunction __in(elem, col) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === \"object\") return elem in col; return false; }\nfunction __size(x) { if (x == null) return 0; if (typeof x === \"string\" || Array.isArray(x)) return x.length; if (typeof x === \"object\") return Object.keys(x).length; return 0; }\nfunction __contains(recv, t) {\n  if (typeof recv === \"string\") return typeof t === \"string\" && recv.includes(t);\n  if (Array.isArray(recv)) return recv.includes(t);\n  if (recv && typeof recv === \"object\") return t in recv;\n  return false;\n}\nfunction __startsWith(s, t) { return typeof s === \"string\" && typeof t === \"string\" && s.startsWith(t); }\nfunction __endsWith(s, t) { return typeof s === \"string\" && typeof t === \"string\" && s.endsWith(t); }\nfunction __matches(s, re) {\n  if (typeof s !== \"string\" || typeof re !== \"string\") return false;\n  try { return new RegExp(re).test(s); } catch { return false; }\n}\nfunction __strLower(s) { return typeof s === \"string\" ? s.toLowerCase() : s; }\nfunction __strUpper(s) { return typeof s === \"string\" ? s.toUpperCase() : s; }\nfunction __listAll(xs, pred) {\n  if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true\n  for (const x of xs) { if (!pred(x)) return false; }\n  return true;\n}\nfunction __listExists(xs, pred) {\n  if (!Array.isArray(xs)) return false;\n  for (const x of xs) { if (pred(x)) return true; }\n  return false;\n}\nfunction __listExistsOne(xs, pred) {\n  if (!Array.isArray(xs)) return false;\n  let count = 0;\n  for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }\n  return count === 1;\n}\nfunction __listFilter(xs, pred) {\n  if (!Array.isArray(xs)) return [];\n  return xs.filter(pred);\n}\nfunction __listMap(xs, fn) {\n  if (!Array.isArray(xs)) return [];\n  return xs.map(fn);\n}\nreturn Boolean(((__get(ctx[\"claim\"], \"supersededById\") === null) || (__get(ctx[\"claim\"], \"supersededById\") !== __get(ctx[\"claim\"], \"id\"))));\n") as (ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>) => boolean;
    const report = __invariantFuzz(predicate, ["claim"], "claim.supersededById == null || claim.supersededById != claim.id", null, null);
    if (report.status !== "non_degenerate") {
      throw new Error("invariant " + "NoSelfSupersession" + " is " + report.status + ": " + report.detail);
    }
    expect(report.witness).toBeDefined();
    expect(report.counterexample).toBeDefined();
  });
  it("FragmentOrderingNonNegative", () => {
    const predicate = new Function("ctx", "oldCtx", "\nfunction __get(o, k) { return (o == null) ? undefined : o[k]; }\nfunction __has(root, segs) {\n  let cur = root;\n  for (const s of segs) {\n    if (cur == null || typeof cur !== \"object\" || !(s in cur)) return false;\n    cur = cur[s];\n  }\n  return cur !== undefined;\n}\nfunction __in(elem, col) { if (Array.isArray(col)) return col.includes(elem); if (col != null && typeof col === \"object\") return elem in col; return false; }\nfunction __size(x) { if (x == null) return 0; if (typeof x === \"string\" || Array.isArray(x)) return x.length; if (typeof x === \"object\") return Object.keys(x).length; return 0; }\nfunction __contains(recv, t) {\n  if (typeof recv === \"string\") return typeof t === \"string\" && recv.includes(t);\n  if (Array.isArray(recv)) return recv.includes(t);\n  if (recv && typeof recv === \"object\") return t in recv;\n  return false;\n}\nfunction __startsWith(s, t) { return typeof s === \"string\" && typeof t === \"string\" && s.startsWith(t); }\nfunction __endsWith(s, t) { return typeof s === \"string\" && typeof t === \"string\" && s.endsWith(t); }\nfunction __matches(s, re) {\n  if (typeof s !== \"string\" || typeof re !== \"string\") return false;\n  try { return new RegExp(re).test(s); } catch { return false; }\n}\nfunction __strLower(s) { return typeof s === \"string\" ? s.toLowerCase() : s; }\nfunction __strUpper(s) { return typeof s === \"string\" ? s.toUpperCase() : s; }\nfunction __listAll(xs, pred) {\n  if (!Array.isArray(xs)) return true; // CEL: all over non-list is vacuously true\n  for (const x of xs) { if (!pred(x)) return false; }\n  return true;\n}\nfunction __listExists(xs, pred) {\n  if (!Array.isArray(xs)) return false;\n  for (const x of xs) { if (pred(x)) return true; }\n  return false;\n}\nfunction __listExistsOne(xs, pred) {\n  if (!Array.isArray(xs)) return false;\n  let count = 0;\n  for (const x of xs) { if (pred(x)) { count++; if (count > 1) return false; } }\n  return count === 1;\n}\nfunction __listFilter(xs, pred) {\n  if (!Array.isArray(xs)) return [];\n  return xs.filter(pred);\n}\nfunction __listMap(xs, fn) {\n  if (!Array.isArray(xs)) return [];\n  return xs.map(fn);\n}\nreturn Boolean((__get(ctx[\"fragment\"], \"ordering\") >= 0));\n") as (ctx: Record<string, unknown>, oldCtx?: Record<string, unknown>) => boolean;
    const report = __invariantFuzz(predicate, ["fragment"], "fragment.ordering >= 0", null, null);
    if (report.status !== "non_degenerate") {
      throw new Error("invariant " + "FragmentOrderingNonNegative" + " is " + report.status + ": " + report.detail);
    }
    expect(report.witness).toBeDefined();
    expect(report.counterexample).toBeDefined();
  });
});
