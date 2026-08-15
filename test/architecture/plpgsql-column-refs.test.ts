// Finding #3 of the drift-risk map, closed in the default suite.
//
// Nine PL/pgSQL functions name database columns as string literals. Nothing
// linked them to `schema.ts`: a rename type-checks, migrates, keeps the drizzle
// snapshot chain intact, and passes the entire pg-mem suite — because pg-mem
// models no triggers at all. The first signal was production.
//
// This resolves every column reference in every EFFECTIVE trigger against the
// live schema. It needs no database, so it runs on every commit; it cannot
// prove a trigger's LOGIC, which is what the real-Postgres backstop suite is
// for. Together they cover the two halves.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { schemaColumnsByTable } from "../_helpers/tenant-owned-tables.js";
import {
  type Migration,
  effectiveDatabaseObjects,
  plpgsqlColumnRefViolations,
} from "../_helpers/plpgsql-refs.js";

function migrations(): Migration[] {
  return readdirSync("drizzle")
    .filter((entry) => entry.endsWith(".sql"))
    .sort()
    .map((entry) => ({ file: `drizzle/${entry}`, sql: readFileSync(join("drizzle", entry), "utf8") }));
}

// A miniature migration history in the shape of the real one: a function whose
// body names columns, a trigger installed on a table, and a stamp trigger that
// addresses its column through a string argument.
const BACKSTOP_FN = `
CREATE OR REPLACE FUNCTION frame_backstop() RETURNS trigger AS $$
BEGIN
  IF NEW."quality_status" IN ('VRF') THEN
    PERFORM 1 FROM "evidence" e WHERE e."claim_id" = NEW."id" AND e."supports" IS TRUE;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS "claims_backstop" ON "claims";
CREATE CONSTRAINT TRIGGER "claims_backstop"
  AFTER INSERT OR UPDATE OF "quality_status" ON "claims"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION frame_backstop();
`;
const STAMP_FN = `
CREATE OR REPLACE FUNCTION stamp_scoped_tenant_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.tenant_id := 't';
  RETURN NEW;
END;
$$;
CREATE TRIGGER "clauses_stamp" BEFORE INSERT ON "clauses"
  FOR EACH ROW EXECUTE FUNCTION stamp_scoped_tenant_id('problem_id');
`;
const COLUMNS = {
  claims: ["id", "tenant_id", "quality_status"],
  evidence: ["id", "claim_id", "supports", "lifecycle"],
  clauses: ["id", "tenant_id", "problem_id"],
};

describe("the PL/pgSQL reference rules bite", () => {
  it("passes a sound history", () => {
    expect(
      plpgsqlColumnRefViolations({
        migrations: [{ file: "drizzle/0001.sql", sql: BACKSTOP_FN + STAMP_FN }],
        columns: COLUMNS,
      }),
    ).toEqual([]);
  });

  it("flags the exact regression: a renamed column the trigger still reads via NEW", () => {
    const violations = plpgsqlColumnRefViolations({
      migrations: [{ file: "drizzle/0001.sql", sql: BACKSTOP_FN }],
      columns: { ...COLUMNS, claims: ["id", "tenant_id", "epistemic_status"] },
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('reads NEW/OLD."quality_status"');
  });

  it("flags a renamed column read through a table alias", () => {
    const violations = plpgsqlColumnRefViolations({
      migrations: [{ file: "drizzle/0001.sql", sql: BACKSTOP_FN }],
      columns: { ...COLUMNS, evidence: ["id", "claim_id", "affirms", "lifecycle"] },
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('e."supports"');
  });

  it("flags a renamed column passed as a trigger argument", () => {
    const violations = plpgsqlColumnRefViolations({
      migrations: [{ file: "drizzle/0001.sql", sql: STAMP_FN }],
      columns: { ...COLUMNS, clauses: ["id", "tenant_id", "problemId"] },
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("passes 'problem_id'");
  });

  it("flags a trigger whose function no migration defines", () => {
    const violations = plpgsqlColumnRefViolations({
      migrations: [
        { file: "drizzle/0001.sql", sql: 'CREATE TRIGGER "t" BEFORE INSERT ON "claims" FOR EACH ROW EXECUTE FUNCTION gone();' },
      ],
      columns: COLUMNS,
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("which no migration defines");
  });

  it("flags a trigger on a table schema.ts does not declare", () => {
    const violations = plpgsqlColumnRefViolations({
      migrations: [{ file: "drizzle/0001.sql", sql: BACKSTOP_FN.replaceAll('"claims"', '"claim_rows"') }],
      columns: COLUMNS,
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("fires on a table schema.ts does not declare");
  });

  it("resolves the EFFECTIVE trigger only — history is immutable, the live state is not", () => {
    // A one-shot backfill in an old migration may legitimately name a column a
    // later migration renamed. What has to agree with today's schema is what the
    // database ends up running, so a dropped trigger stops being checked and a
    // replaced function is checked in its latest form only.
    const dropped = plpgsqlColumnRefViolations({
      migrations: [
        { file: "drizzle/0001.sql", sql: BACKSTOP_FN },
        { file: "drizzle/0002.sql", sql: 'DROP TRIGGER IF EXISTS "claims_backstop" ON "claims";' },
      ],
      columns: { ...COLUMNS, claims: ["id", "tenant_id", "epistemic_status"] },
    });
    expect(dropped).toEqual([]);

    const replaced = plpgsqlColumnRefViolations({
      migrations: [
        { file: "drizzle/0001.sql", sql: BACKSTOP_FN },
        {
          file: "drizzle/0002.sql",
          sql: `CREATE OR REPLACE FUNCTION frame_backstop() RETURNS trigger AS $$
BEGIN
  IF NEW."epistemic_status" IN ('VRF') THEN RETURN NULL; END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;`,
        },
      ],
      columns: { ...COLUMNS, claims: ["id", "tenant_id", "epistemic_status"] },
    });
    expect(replaced).toEqual([]);
  });
});

describe("the live triggers resolve against schema.ts", () => {
  it("every column named by an installed trigger still exists", () => {
    expect(plpgsqlColumnRefViolations({ migrations: migrations(), columns: schemaColumnsByTable() })).toEqual([]);
  });

  it("has triggers to resolve in the first place", () => {
    // The A9 backstop, the A3 write-path stamp and the tenant-stamp family. If
    // this drops to zero the guard above passes vacuously, which is precisely
    // how a check stops checking.
    const { functions, triggers } = effectiveDatabaseObjects(migrations());
    expect(triggers.size).toBeGreaterThanOrEqual(40);
    expect(functions.size).toBeGreaterThanOrEqual(5);
    expect([...triggers.values()].some((t) => t.fn === "frame_claim_evidence_backstop")).toBe(true);
    expect([...triggers.values()].some((t) => t.fn === "stamp_write_path")).toBe(true);
  });
});
