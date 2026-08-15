// S7 architecture guard — a lease must never become a permission.
//
// The design rule is a NEGATIVE one: no write path consults a lease. Negative
// invariants rot silently, because nothing fails on the day someone adds the
// first consultation — and the slide from "advisory" to "authorization" is
// gradual, with every individual step looking reasonable ("just refuse the
// write if someone else is clearly working on it…").
//
// The consequence of that slide is concrete: a lease that can block a write
// means a dead agent's forgotten lease strands the ledger until a human
// intervenes. Expiry exists so nothing needs rescuing; consultation would
// re-introduce exactly what expiry was designed to prevent.
//
// So the rule is pinned mechanically: the `leases` table is readable and
// writable from ONE module. Anything else importing it is a design change that
// has to be argued, not slipped in.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const OWNER = join("src", "application", "frame", "leases.ts");
const SCHEMA = join("src", "generated", "db", "schema.ts");

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, acc);
    else if (full.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

const files = sourceFiles("src").filter((f) => f !== OWNER && f !== SCHEMA);

describe("leases are advisory, not authorization", () => {
  it("only the lease module touches the leases table", () => {
    // Table USAGE, not the word: `errors/factories.ts` explains the rule in
    // prose and `buildApp.ts` registers the routes. Neither reads a lease.
    // Named columns, not `leases.` — the import path `frame/leases.js` would
    // otherwise match and make buildApp's route wiring look like consultation.
    const usesTable = (text: string) =>
      /\b(from|insert|update|delete)\(\s*leases\s*\)/.test(text) ||
      /\bleases\.(id|tenantId|problemId|subjectType|subjectId|frameSessionId|acquiredAt|expiresAt|releasedAt|version)\b/.test(
        text,
      );
    const offenders = files.filter((f) => usesTable(readFileSync(f, "utf8")));
    expect(
      offenders,
      `only ${OWNER} may read or write leases — a lease consulted by a write path is a lock, ` +
        "and an expired lock strands the ledger",
    ).toEqual([]);
  });

  it("no gate, factory or middleware imports the lease module", () => {
    const offenders = files.filter((f) => /from ["'].*frame\/leases\.js["']/.test(readFileSync(f, "utf8")));
    // buildApp registers the routes; that is wiring, not consultation.
    const consulting = offenders.filter((f) => !f.endsWith(join("generated", "buildApp.ts")));
    expect(consulting, "only buildApp may import the lease module, and only to register its routes").toEqual([]);
  });

  it("the CRUD write path contains no lease check", () => {
    // The place a lock would most naturally be added, named explicitly so the
    // guard fails loudly rather than by coincidence of file layout.
    const factory = readFileSync(join("src", "application", "crud", "factory.ts"), "utf8");
    expect(/lease/i.test(factory), "src/application/crud/factory.ts must not mention leases").toBe(false);
  });

  it("the lease module itself declares the rule, so the next reader meets it first", () => {
    const owner = readFileSync(OWNER, "utf8");
    expect(owner).toMatch(/never an authorization boundary/i);
  });
});
