// Finding #7 of the drift-risk map: the audit-parity scan is file-level.
//
// `auditParityViolations()` asks whether a FILE that moves epistemic state ever
// mentions `recordSystemClaimMutation`. A file that audits in one branch and
// not another passes — and that is how A5's reconciliation quarantine action
// shipped unaudited (ADR-0028 §2.4). A behavioural test caught it; the static
// guard could not.
//
// This asks the same question per enclosing BLOCK, over the real TypeScript AST.
// The two are complements and both stay: the crude scan catches a mutation
// written in a shape nobody anticipated, and this one catches the branch.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { AUDIT_EXEMPT_BLOCKS, EPISTEMIC_COLUMNS as CANONICAL_COLUMNS } from "../../src/domain/law-parity.js";
import {
  EPISTEMIC_COLUMNS,
  auditBlockParityViolations,
  epistemicWrites,
  writeKey,
} from "../_helpers/audit-parity-ast.js";

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, acc);
    else if (full.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

function liveSources(): Array<{ path: string; text: string }> {
  return sourceFiles("src").map((path) => ({ path: path.replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));
}

// The shape of the real thing, small enough that each case below changes ONE
// property of it.
const AUDITED = `
async function demote(db: any) {
  for (const claim of claims) {
    await db.update(claims).set({ qualityStatus: "OPN" }).where(eq(claims.id, claim.id));
    await recordSystemClaimMutation({ claimId: claim.id }, db);
  }
}
`;

describe("the block-level audit-parity rule bites", () => {
  const run = (text: string, exempt: Record<string, string> = {}) =>
    auditBlockParityViolations([{ path: "src/x.ts", text }], exempt);

  it("passes a write whose block audits", () => {
    expect(run(AUDITED)).toEqual([]);
  });

  it("FLAGS THE A5 SHAPE: one branch audits, the sibling branch does not", () => {
    // The exact defect. File-level, this file mentions the helper and passes.
    const branched = `
async function reconcile(db: any) {
  if (demoted) {
    await db.update(claims).set({ qualityStatus: "OPN" });
    await recordSystemClaimMutation({ claimId }, db);
  } else {
    await db.update(claims).set({ quarantined: true });
  }
}
`;
    const violations = run(branched);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("writes quarantined");
    expect(violations[0]).toContain("enclosing block never calls recordSystemClaimMutation");
  });

  it("accepts an audit nested deeper inside the same block", () => {
    // `raiseConflict` in crud/factory.ts is exactly this: the write sits at the
    // function-body level and the audit runs inside a loop below it. Demanding
    // the same nesting depth would fail correct code.
    const nested = `
async function raiseConflict(db: any) {
  await db.update(claims).set({ quarantined: true });
  for (const row of before) {
    await recordSystemClaimMutation({ claimId: row.id }, db);
  }
}
`;
    expect(run(nested)).toEqual([]);
  });

  it("ignores a Map.set that happens to carry an epistemic key", () => {
    // `planned.set(claim.id, { from: claim.qualityStatus })` in domain/sweep.ts.
    // A first argument that is not an object literal is not a drizzle update.
    const mapSet = `
function plan() {
  planned.set(claim.id, { from: claim.qualityStatus, causes });
}
`;
    expect(run(mapSet)).toEqual([]);
  });

  it("ignores a .set that touches no epistemic column", () => {
    const other = `
async function touch(db: any) {
  await db.update(claims).set({ updatedAt: now, dirty: false });
}
`;
    expect(run(other)).toEqual([]);
  });

  it("silences a flagged write only through a declared exemption", () => {
    const unaudited = `
async function resolve(db: any) {
  await db.update(claims).set({ lifecycleStatus: "superseded" });
}
`;
    expect(run(unaudited)).toHaveLength(1);
    expect(
      run(unaudited, {
        "src/x.ts#resolve":
          "Authored supersession: the reviewer is recorded on the row and in claimAuditLog directly, "
          + "so the mutation is audited — just not through the helper meant for authorless changes.",
      }),
    ).toEqual([]);
  });

  it("rejects an exemption whose write now audits (stale, both directions)", () => {
    const violations = run(AUDITED, {
      "src/x.ts#demote":
        "A reason long enough to pass the substance check but describing a state that no longer holds.",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("stale");
  });

  it("rejects an exemption too thin to be a decision", () => {
    const unaudited = `
async function resolve(db: any) {
  await db.update(claims).set({ lifecycleStatus: "superseded" });
}
`;
    const violations = run(unaudited, { "src/x.ts#resolve": "authored" });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("too thin to be a decision");
  });

  it("names the enclosing function, so the key survives an edit above it", () => {
    const writes = epistemicWrites("src/x.ts", AUDITED);
    expect(writes).toHaveLength(1);
    expect(writes[0].enclosing).toBe("demote");
    expect(writeKey(writes[0])).toBe("src/x.ts#demote");
  });

  it("finds a write the line-oriented scan misses across a multi-line call", () => {
    // reconcile.ts writes its `.set({ … })` across several lines; a grep with a
    // fixed -A window walks straight past it. The AST does not care.
    const multiline = `
async function run(db: any) {
  await db
    .update(claims)
    .set({
      updatedAt: now,
      qualityStatus: "OPN",
    })
    .where(eq(claims.id, id));
}
`;
    expect(run(multiline)).toHaveLength(1);
  });
});

describe("every epistemic write in the live tree records itself", () => {
  it("has writes to check", () => {
    // A rule over a discovered set fails open when the set empties.
    const writes = liveSources().flatMap((file) => epistemicWrites(file.path, file.text));
    expect(writes.length, "the sweep, reconciliation, conflicts and the authored paths").toBeGreaterThanOrEqual(5);
    expect(writes.some((w) => w.file.endsWith("frame/sweep.ts"))).toBe(true);
    expect(writes.some((w) => w.file.endsWith("frame/reconcile.ts"))).toBe(true);
  });

  it("every unaudited block is declared, and every declaration is still true", () => {
    expect(auditBlockParityViolations(liveSources(), AUDIT_EXEMPT_BLOCKS)).toEqual([]);
  });

  it("reads the epistemic columns from law-parity rather than mirroring them", () => {
    // One list, two consumers. A fourth column added to law-parity extends this
    // rule automatically instead of silently leaving it behind.
    expect([...EPISTEMIC_COLUMNS]).toEqual([...CANONICAL_COLUMNS]);
  });
});
