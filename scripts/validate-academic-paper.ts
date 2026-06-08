// Validator for academic-paper instances.
//
// Asserts whether a JSON instance conforms to the academic-paper schema in
// static/refs/schemas/academic-paper.ts — both the per-entity Zod contracts AND the
// cross-entity referential integrity wired into RefinedAcademicPaperSchema
// (foreign-key resolution, acyclic derivesFrom/supersededBy graphs, etc.).
//
// ARCHITECTURAL CONTRACT (PALS's LAW) — the instance is UNTRUSTED. This module
// exists precisely because "looks right" is not "is right": every structural
// and referential rule is checked explicitly and every violation is reported,
// not summarized away.
//
// Usage:
//   npx tsx scripts/validate-academic-paper.ts [path/to/instance.json]
//   (defaults to static/fixture/relativity-instance.json)
// Exit code 0 = valid, 1 = invalid, 2 = usage/IO error.

import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

import { z } from "zod";

import { RefinedAcademicPaperSchema } from "../static/refs/schemas/academic-paper.ts";

export interface ValidationIssue {
  path: string;
  code: string;
  message: string;
}

export interface ValidationReport {
  ok: boolean;
  issues: ValidationIssue[];
  /** The parsed value (with schema defaults applied) when ok; else undefined. */
  value?: z.infer<typeof RefinedAcademicPaperSchema>;
}

/** Validate an already-parsed instance against the refined academic-paper schema. */
export function validateAcademicPaper(data: unknown): ValidationReport {
  const result = RefinedAcademicPaperSchema.safeParse(data);
  if (result.success) {
    return { ok: true, issues: [], value: result.data };
  }
  const issues = result.error.issues.map((i) => ({
    path: i.path.length ? i.path.map(String).join(".") : "(root)",
    code: i.code,
    message: i.message,
  }));
  return { ok: false, issues };
}

const DEFAULT_FIXTURE = "static/fixture/relativity-instance.json";

/** Count the top-level collections so a pass shows what was actually checked. */
function summarize(value: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [key, v] of Object.entries(value)) {
    if (Array.isArray(v)) lines.push(`    ${key}: ${v.length}`);
  }
  return lines.join("\n");
}

function runCli(argv: string[]): number {
  const file = argv[2] ?? DEFAULT_FIXTURE;
  const abs = path.resolve(process.cwd(), file);

  let raw: string;
  try {
    raw = readFileSync(abs, "utf8");
  } catch (err) {
    console.error(`✗ cannot read ${file}: ${(err as Error).message}`);
    return 2;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`✗ ${file} is not valid JSON: ${(err as Error).message}`);
    return 2;
  }

  const report = validateAcademicPaper(parsed);
  if (report.ok) {
    console.log(`✓ VALID — ${file} conforms to RefinedAcademicPaperSchema`);
    console.log(`  paper: ${(report.value as { paper?: { id?: string } }).paper?.id ?? "(unknown id)"}`);
    console.log("  collections:");
    console.log(summarize(report.value as Record<string, unknown>));
    return 0;
  }

  console.error(`✗ INVALID — ${file} violates RefinedAcademicPaperSchema (${report.issues.length} issue${report.issues.length === 1 ? "" : "s"}):`);
  for (const issue of report.issues) {
    console.error(`  • ${issue.path}\n      [${issue.code}] ${issue.message}`);
  }
  return 1;
}

// Run only when invoked directly (not when imported by a test).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(runCli(process.argv));
}

// Surface the resolved __filename for tooling that wants it.
export const __validatorPath = fileURLToPath(import.meta.url);
