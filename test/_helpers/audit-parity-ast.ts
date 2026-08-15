// Audit parity at BLOCK level — the branch the file-level scan cannot see.
//
// ── WHY THE CRUDE SCAN WAS NOT ENOUGH ───────────────────────────────────────
//
// `src/domain/law-parity.ts` asks: does this FILE mutate a claim's epistemic
// state without ever mentioning `recordSystemClaimMutation`? That was the right
// first move — it catches a mutation written in a way nobody anticipated, and a
// false positive costs one exemption line with a reason attached.
//
// What it cannot catch is a file that audits in one branch and not another.
// That is not hypothetical: A5's reconciliation quarantine action shipped
// UNAUDITED precisely because the demotion branch in the same file called the
// helper, so the file passed. ADR-0028 §2.4 records it; a behavioural test
// caught it, not the static guard.
//
// ── THE RULE ────────────────────────────────────────────────────────────────
//
// For every `.set({ … qualityStatus | lifecycleStatus | quarantined … })`, the
// NEAREST ENCLOSING BLOCK must also contain a `recordSystemClaimMutation` call
// somewhere in its subtree. Block, not file: a sibling `if` branch that audits
// is a different block, so it no longer excuses this one.
//
// ── WHY THE TYPESCRIPT COMPILER AND NOT ts-morph ────────────────────────────
//
// `typescript` is already a devDependency; ts-morph would be a new one for a
// walk this small (CLAUDE.md: no unnecessary dependencies). This module lives in
// `test/` rather than `src/domain/` for the same reason the dependency matters:
// nothing shipped should import a compiler.
import ts from "typescript";

// Imported, not mirrored: two lists of the same three columns would drift the
// first time a fourth is added, and this rule would go quiet on it.
import { EPISTEMIC_COLUMNS } from "../../src/domain/law-parity.js";

export { EPISTEMIC_COLUMNS };

const AUDIT_HELPER = "recordSystemClaimMutation";

export interface EpistemicWrite {
  /** Repo-relative path. */
  file: string;
  /** 1-based line of the `.set(` call. */
  line: number;
  /** Nearest enclosing named function, or `<module>`. */
  enclosing: string;
  /** Which epistemic columns this write touches. */
  columns: string[];
  /** Does the nearest enclosing block also audit? */
  audited: boolean;
}

function propertyNames(literal: ts.ObjectLiteralExpression): string[] {
  const names: string[] = [];
  for (const property of literal.properties) {
    const name = property.name;
    if (name === undefined) continue;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name)) names.push(name.text);
  }
  return names;
}

/**
 * A drizzle `.set({ … })` and nothing else. `map.set(key, { … })` has a
 * non-literal first argument and is excluded by construction — the sweep's
 * `planned.set(claim.id, { from: claim.qualityStatus })` would otherwise be a
 * permanent false positive.
 */
function epistemicSetCall(node: ts.Node): { columns: string[] } | null {
  if (!ts.isCallExpression(node)) return null;
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "set") return null;
  const [first] = node.arguments;
  if (first === undefined || !ts.isObjectLiteralExpression(first)) return null;
  const columns = propertyNames(first).filter((n) => (EPISTEMIC_COLUMNS as readonly string[]).includes(n));
  return columns.length > 0 ? { columns } : null;
}

/** The nearest enclosing `{ … }`, or the source file when the write is top-level. */
function enclosingBlock(node: ts.Node): ts.Node {
  let current: ts.Node | undefined = node.parent;
  while (current !== undefined) {
    if (ts.isBlock(current) || ts.isSourceFile(current)) return current;
    current = current.parent;
  }
  return node.getSourceFile();
}

/** The nearest named function, for a message a reader can act on. */
function enclosingName(node: ts.Node): string {
  let current: ts.Node | undefined = node.parent;
  while (current !== undefined) {
    if (ts.isFunctionDeclaration(current) || ts.isMethodDeclaration(current)) {
      if (current.name !== undefined) return current.name.getText();
    }
    if (ts.isFunctionExpression(current) || ts.isArrowFunction(current)) {
      const parent = current.parent;
      if (parent !== undefined && ts.isVariableDeclaration(parent)) return parent.name.getText();
      if (parent !== undefined && ts.isPropertyAssignment(parent)) return parent.name.getText();
    }
    current = current.parent;
  }
  return "<module>";
}

function containsAuditCall(root: ts.Node): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : "";
      if (name === AUDIT_HELPER) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(root, visit);
  return found;
}

/** Every epistemic write in a source file, with whether its block audits. */
export function epistemicWrites(file: string, text: string): EpistemicWrite[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const writes: EpistemicWrite[] = [];
  const visit = (node: ts.Node): void => {
    const hit = epistemicSetCall(node);
    if (hit !== null) {
      const block = enclosingBlock(node);
      writes.push({
        file,
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        enclosing: enclosingName(node),
        columns: hit.columns,
        audited: containsAuditCall(block),
      });
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return writes;
}

/** `path#function` — stable across line shifts, unlike `path:line`. */
export function writeKey(write: EpistemicWrite): string {
  return `${write.file}#${write.enclosing}`;
}

/**
 * Violations of "every branch that moves epistemic state also records it".
 *
 * Checked in both directions: an exemption whose write now audits, or whose
 * function no longer exists, is a stale claim about the system — the same
 * failure mode the reverse-direction check found in `AUDIT_EXEMPT_MUTATORS`,
 * where a file had been exempted on an assumption that was never true.
 */
export function auditBlockParityViolations(
  files: ReadonlyArray<{ path: string; text: string }>,
  exempt: Readonly<Record<string, string>>,
  minRationale = 60,
): string[] {
  const violations: string[] = [];
  const seen = new Set<string>();

  for (const file of files) {
    for (const write of epistemicWrites(file.path.replaceAll("\\", "/"), file.text)) {
      const key = writeKey(write);
      if (!write.audited) seen.add(key);
      if (write.audited || exempt[key] !== undefined) continue;
      violations.push(
        `${write.file}:${write.line} (${write.enclosing}) writes ${write.columns.join(", ")} but its `
          + `enclosing block never calls ${AUDIT_HELPER}. A sibling branch that audits does not cover `
          + `this one — that is exactly how A5's quarantine action shipped unaudited (ADR-0028 §2.4).`,
      );
    }
  }

  for (const [key, reason] of Object.entries(exempt)) {
    if (!seen.has(key)) {
      violations.push(
        `${key} is exempt from block-level audit parity but has no unaudited epistemic write — a stale `
          + `exemption masks the next real one.`,
      );
      continue;
    }
    if (reason.trim().length < minRationale) {
      violations.push(`${key}: the exemption rationale is too thin to be a decision.`);
    }
  }

  return violations.sort();
}
