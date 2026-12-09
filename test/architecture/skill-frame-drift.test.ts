import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ENTITIES } from "../../src/application/crud/entities.js";
import { ERROR_REGISTRY, REMEDIATION_ACTIONS } from "../../src/generated/errors.js";

/**
 * Drift guard for the agent-facing skill
 * (`.claude/skills/frame-problem-solving/` — `SKILL.md` and the `references/`
 * files it loads on demand).
 *
 * The skill tells an AI agent which remediation to dispatch on, which `law` and
 * `rule` identify each refusal, and which endpoints to call. Every one of those
 * is a name the server owns. A skill naming a rule the code no longer emits does
 * not fail loudly — it quietly teaches an agent to wait for a branch that never
 * arrives, which is the worst failure mode this repository has: confident,
 * plausible, and wrong.
 *
 * So the skill is treated like every other derived artifact here: it may only
 * name identifiers the code actually emits. This does NOT check that the code's
 * identifiers all appear in the skill — a skill is allowed to be a curated
 * subset — only that nothing it names is fictional.
 *
 * The guard reads the WHOLE skill directory. A reference file is loaded into an
 * agent's context exactly like SKILL.md is, so a table moved into `references/`
 * to keep the main file short must not thereby leave the guard.
 *
 * Names are half of it. Whether the calls the skill shows actually work is held
 * by `test/routes/skill-frame-walkthrough.test.ts`, which needs the write path.
 */

const SKILL_DIR = ".claude/skills/frame-problem-solving";
const SKILL = path.join(SKILL_DIR, "SKILL.md");
const REFERENCES = path.join(SKILL_DIR, "references");

/** Reference files, as paths relative to the skill directory. */
function referenceFiles(): string[] {
  return readdirSync(REFERENCES)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => `references/${name}`);
}

function sourceText(): string {
  const parts: string[] = [];
  (function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (full.endsWith(".ts")) parts.push(readFileSync(full, "utf8"));
    }
  })("src");
  return parts.join("\n");
}

/** Every token the skill wraps in backticks. */
function backticked(skill: string): string[] {
  return [...skill.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
}

describe("the FRAME skill is one navigable document", () => {
  const main = readFileSync(SKILL, "utf8");

  it("declares the frontmatter a skill loader needs", () => {
    expect(main.startsWith("---\n")).toBe(true);
    expect(main).toMatch(/^name: frame-problem-solving$/m);
    expect(main).toMatch(/^description: .{40,}/m);
  });

  it("keeps the always-loaded file short enough to be read whole", () => {
    // SKILL.md enters an agent's context on every trigger; the reference files
    // only when the task reaches for them. Past this length the main file stops
    // being a loop an agent holds in mind and becomes a manual it skims — and a
    // skimmed gate is a skipped gate. Move detail to `references/`, not here.
    expect(main.split("\n").length).toBeLessThanOrEqual(500);
  });

  it("links every reference file, and links none that does not exist", () => {
    const linked = new Set([...main.matchAll(/\]\((references\/[a-z-]+\.md)(?:#[a-z0-9-]*)?\)/g)].map((m) => m[1]));
    const present = referenceFiles();
    expect(present.length, "the skill is expected to carry reference files").toBeGreaterThan(0);
    // An unlinked reference is never loaded: it is documentation nobody reads,
    // drifting where no agent will notice.
    expect(present.filter((file) => !linked.has(file)), "reference files SKILL.md never points to").toEqual([]);
    expect([...linked].filter((file) => !present.includes(file)), "links to reference files that do not exist").toEqual([]);
  });

  it("stamps every file with the disclaimer", () => {
    for (const file of ["SKILL.md", ...referenceFiles()]) {
      const text = readFileSync(path.join(SKILL_DIR, file), "utf8");
      expect(text.startsWith("---\n"), `${file} has no frontmatter`).toBe(true);
      expect(text, `${file} lacks the disclaimer`).toMatch(/^disclaimer:\n {2}notice: >-/m);
      expect(text, `${file} does not say what generated it`).toMatch(/^ {2}generated_by: ".+"$/m);
    }
  });
});

describe("the FRAME skill names only identifiers the server emits", () => {
  const skill = ["SKILL.md", ...referenceFiles()]
    .map((file) => readFileSync(path.join(SKILL_DIR, file), "utf8"))
    .join("\n");
  const src = sourceText();
  const tokens = backticked(skill);

  it("dispatches only on published remediation actions", () => {
    const published = new Set<string>(REMEDIATION_ACTIONS);
    // Actions appear in prose and in the refusal table; match the exact literals.
    const named = tokens.filter((t) => /^[a-z][a-z_]*$/.test(t) && published.has(t));
    expect(named.length, "the skill must actually name some actions").toBeGreaterThan(5);

    // EVERY snake_case token is an action claim. A prefix allowlist would have
    // missed `supply_certificate` — a plausible action ADR-0016 deliberately did
    // NOT ship because no gate emits it, and therefore the single most likely
    // thing to be wrongly documented here. Field names in this skill are
    // camelCase, so a snake_case token is either an action or a schema enum
    // value (`depends_on` is one). Anything that is neither is invented.
    const schema = readFileSync("src/generated/db/schema.ts", "utf8");
    const actionish = tokens.filter((t) => /^[a-z]+(_[a-z]+)+$/.test(t));
    const unknown = actionish.filter((t) => !published.has(t) && !schema.includes(`"${t}"`));
    expect(unknown, `not in REMEDIATION_ACTIONS: ${unknown.join(", ")}`).toEqual([]);
  });

  it("names only `law` values some gate emits", () => {
    const emitted = new Set([...src.matchAll(/law: "([^"]+)"/g)].map((m) => m[1]));
    const lawish = tokens.filter((t) => /^(C\d|ADR-\d{4}:|VISION:|FRAME:|reference-policy:)/.test(t));

    expect(lawish.length, "the skill must name some laws").toBeGreaterThan(5);
    const unknown = lawish.filter((t) => !emitted.has(t));
    expect(unknown, `no gate emits: ${unknown.join(", ")}`).toEqual([]);
  });

  it("names only `violations[].rule` ids some gate emits", () => {
    const emitted = new Set([...src.matchAll(/rule: "([^"]+)"/g)].map((m) => m[1]));
    // Rule ids are kebab-case with at least one hyphen; filter out prose and paths.
    const ruleish = tokens.filter(
      (t) => /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(t) && !t.startsWith("frame-") && !t.includes("/"),
    );
    const named = ruleish.filter((t) => emitted.has(t));
    expect(named.length, "the skill must name some rules").toBeGreaterThan(8);

    // A kebab token that resembles a rule but is unknown is either drift or prose;
    // the allowlist keeps genuine prose out of the assertion.
    const PROSE = new Set([
      "scope-repair",
      "problem-studio",
      "read-only",
      "multi-tenant",
      "kebab-case",
      "x-tenant", // an HTTP header, not a rule id
      "claim-audit-log", // a CRUD resource path (ADR-0026), not a rule id
    ]);
    // A kebab-case schema enum value (an evidence `kind`, say) is a real name
    // the server owns, just not a rule.
    const schema = readFileSync("src/generated/db/schema.ts", "utf8");
    const unknown = ruleish.filter((t) => !emitted.has(t) && !PROSE.has(t) && !schema.includes(`"${t}"`));
    expect(unknown, `no gate emits rule: ${unknown.join(", ")}`).toEqual([]);
  });

  it("names only ER:* classes in the registry", () => {
    const codes = new Set(Object.values(ERROR_REGISTRY).map((r) => r.code));
    const named = [...skill.matchAll(/ER:[A-Z]+/g)].map((m) => m[0]);

    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((c) => !codes.has(c as never))).toEqual([]);
  });

  it("calls only CRUD resources that exist", () => {
    const resources = new Set(ENTITIES.map((e) => e.resource));
    // Root-level collection paths the skill instructs an agent to POST/GET.
    const called = new Set(
      [...skill.matchAll(/(?:POST|GET|PATCH)\s+\/([a-z-]+)/g)].map((m) => m[1]),
    );
    // `leases` is a frame SERVICE route (ADR-0023), not a CRUD entity: acquire,
    // renew and release carry contention semantics a uniform PATCH cannot express.
    // `system` is the A6 state view (ADR-0027): a read model over the registry,
    // the ledger and the findings — deliberately not an entity.
    const NON_CRUD = new Set([
      "problems", "errors", "frame", "openapi", "healthz", "docs", "redoc", "leases", "system",
      "auth", // self-service identity (ADR-0018): register and login, not an entity
    ]);

    const unknown = [...called].filter((r) => !resources.has(r) && !NON_CRUD.has(r));
    expect(unknown, `not a CRUD resource or known route: ${unknown.join(", ")}`).toEqual([]);
  });

  it("references non-CRUD routes that are actually registered", () => {
    const registered = new Set(
      [...src.matchAll(/app\.(?:get|post|patch)\("([^"]+)"/g)].map((m) => m[1]),
    );
    // Normalize the skill's {param} form to the Fastify :param form.
    const referenced = [...skill.matchAll(/(?:POST|GET)\s+(\/[a-z-]+\/\{[a-zA-Z]+\}\/[a-z-]+(?:\/[a-z-]+)*)/g)].map((m) =>
      m[1].replace(/\{[a-zA-Z]+\}/g, ":id"),
    );
    const normalized = new Set([...registered].map((r) => r.replace(/:[a-zA-Z]+/g, ":id")));

    expect(referenced.length, "the skill must reference some workflow routes").toBeGreaterThan(3);
    const unknown = referenced.filter((r) => !normalized.has(r));
    expect(unknown, `not registered: ${unknown.join(", ")}`).toEqual([]);
  });

  it("uses enum values the schema actually defines", () => {
    const schema = readFileSync("src/generated/db/schema.ts", "utf8");
    const evidenceTypes = [...skill.matchAll(/`(E:[A-Z]{3})`/g)].map((m) => m[1]);
    const qualityStatuses = [...skill.matchAll(/`(VRF|RFT|RCL|ASR|DRV|CNJ|UNK|OPN)`/g)].map((m) => m[1]);
    const formalization = [...skill.matchAll(/"(FL-\d)"/g)].map((m) => m[1]);

    for (const value of [...new Set([...evidenceTypes, ...qualityStatuses, ...formalization])]) {
      expect(schema, `${value} is not in the schema enums`).toContain(`"${value}"`);
    }
    expect(evidenceTypes.length + qualityStatuses.length).toBeGreaterThan(5);
  });

  it("names only FRAME codes a code family defines", () => {
    // `V:SOL`, `TM-5`, `TO:FAL`, `FR:DED`, `ST:SEA`, `HR:CMP`, `GT-3`… The skill
    // used to tell an agent to "record a verdict or terminationReason" and name
    // no value of either; now that it names them, each one is a claim about an
    // enum. `ER:*` is excluded here — the registry check above owns it.
    const families = readFileSync("src/generated/db/schema.ts", "utf8") + readFileSync("src/domain/frame-core.ts", "utf8");
    const codes = [...new Set(tokens.filter((t) => /^(?:[A-Z]{1,3}:[A-Z]{2,4}|[A-Z]{2,3}-\d)$/.test(t) && !t.startsWith("ER:")))];

    expect(codes.length, "the skill must name the codes it tells an agent to send").toBeGreaterThan(20);
    const unknown = codes.filter((code) => !families.includes(`"${code}"`));
    expect(unknown, `not a FRAME code: ${unknown.join(", ")}`).toEqual([]);

    const phases = [...skill.matchAll(/`(ACT|CTD|SUP|VAC)`/g)].map((m) => m[1]);
    expect(phases.length, "the skill must name the lifecycle phases").toBeGreaterThan(2);
    for (const phase of new Set(phases)) expect(families).toContain(`"${phase}"`);
  });

  it("keeps the prime directive and the honest MCP statement intact", () => {
    // These two are load-bearing: the first is the whole operating contract, the
    // second routes an MCP host to the real server — @problem-studio/mcp in the
    // frame-sdk monorepo (released against this API; its drift gate covers every
    // spec operation) — instead of denying it exists. The original "no MCP
    // server" claim was factually wrong the day it was written.
    // Both belong in SKILL.md itself: a contract an agent only meets if it
    // happens to open a reference file is not the operating contract.
    const main = readFileSync(SKILL, "utf8");
    expect(main).toContain("NEVER parse `detail`");
    expect(main).toMatch(/@problem-studio\/mcp/);
    expect(skill).not.toMatch(/no MCP server for problem-studio/i);
  });
});
