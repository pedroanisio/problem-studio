// Does the pipeline actually run the real-Postgres proofs? — pure rules.
//
// ── THE DEFECT THIS ENCODES ─────────────────────────────────────────────────
//
// `.github/workflows/ci.yml` stood up a Postgres 16 service and then ran ONE
// file against it (`test:postgres-rls` → tenant-rls.postgres.test.ts). The
// adversarial-bypass suite, the A9 backstop proof, the S3 gate-serialization
// race proof and the A3 write-path provenance proof — 55 assertions, every one
// of them written because pg-mem cannot express what it checks — never ran in
// CI at all. They did not fail there: they SKIPPED, which no summary line
// distinguishes from passing.
//
// So the wiring itself is the thing under test. These rules read ci.yml and
// package.json as data and answer one question: is every `*.postgres.test.ts`
// file selected by a step that provides a database?
//
// ── WHY PURE FUNCTIONS AND NOT ASSERTIONS ───────────────────────────────────
//
// Same reason as `src/domain/law-parity.ts`: a static check that cannot fail is
// the characteristic failure mode of static checks. Because these are functions
// over inputs, the test suite runs them against deliberately broken workflows
// and proves each rule bites before trusting the one that says the real ci.yml
// is sound.

/** How the guard models vitest's own file filtering. */
export interface PostgresWiringInputs {
  /** Raw text of .github/workflows/ci.yml. */
  workflow: string;
  /** package.json `scripts` map. */
  scripts: Readonly<Record<string, string>>;
  /** Repo-relative POSIX paths of every real-Postgres proof file. */
  proofFiles: readonly string[];
  /** proofFile → its source text, for the shared-gate rule. */
  sources: Readonly<Record<string, string>>;
}

const URL_VAR = "REAL_POSTGRES_DATABASE_URL";
const REQUIRE_VAR = "REQUIRE_REAL_POSTGRES";
const SHARED_GATE = "describeRealPostgres";

/**
 * Split a workflow into step blocks. Steps are list items at six-space indent
 * under `steps:`; splitting on that boundary keeps a step's `run:` and its
 * `env:` together, which is the whole point — the URL may be declared in either.
 */
export function workflowSteps(workflow: string): string[] {
  return workflow
    .split(/\n {6}- /)
    .slice(1)
    .map((block) => block.replace(/\n(?=\S)[\s\S]*$/, ""));
}

/** `npm run <name>` invocations inside a step block. */
function npmScriptsIn(block: string): string[] {
  return [...block.matchAll(/npm run ([A-Za-z0-9:_-]+)/g)].map((m) => m[1]);
}

/**
 * The positional file filters a vitest invocation passes. Flags and their
 * `--flag=value` forms are dropped; env-var prefixes before `vitest` are not
 * filters. A `--flag value` pair (separate value) would be misread as a filter
 * — no script in this repo uses that form, and a stray filter can only make the
 * guard MORE permissive about which files it thinks are covered, so the rules
 * below re-check coverage per file rather than trusting a filter count.
 */
export function vitestFilters(command: string): string[] {
  const tokens = command.trim().split(/\s+/);
  const vitestAt = tokens.findIndex((t) => t === "vitest" || t.endsWith("/vitest"));
  if (vitestAt === -1) return [];
  const after = tokens.slice(vitestAt + 1);
  const runAt = after.indexOf("run");
  const args = runAt === -1 ? after : after.slice(runAt + 1);
  return args.filter((t) => !t.startsWith("-"));
}

/** vitest matches a positional filter against the test file path by substring. */
function filterSelects(filters: readonly string[], file: string): boolean {
  return filters.some((f) => file.includes(f.replace(/\/$/, "")));
}

/**
 * Violations of "every real-Postgres proof runs in CI, and cannot skip there".
 *
 * R1 — some CI step must provide `REAL_POSTGRES_DATABASE_URL`.
 * R2 — every proof file must be selected by a script that step runs.
 * R3 — that step must also set `REQUIRE_REAL_POSTGRES`, so a dropped URL fails
 *      instead of skipping.
 * R4 — every proof file must gate through the shared `describeRealPostgres`,
 *      so a new suite cannot reintroduce a private silent-skip gate.
 */
export function postgresProofWiringViolations(inputs: PostgresWiringInputs): string[] {
  const violations: string[] = [];
  const { workflow, scripts, proofFiles, sources } = inputs;

  const dbSteps = workflowSteps(workflow).filter((block) => block.includes(URL_VAR));
  if (dbSteps.length === 0) {
    violations.push(
      `no CI step sets ${URL_VAR} — the real-Postgres proofs cannot run in the pipeline at all, and `
        + "they report as skipped rather than failed, so nothing would say so.",
    );
    return violations;
  }

  const covered = new Map<string, string>();
  let requiredSomewhere = false;
  for (const block of dbSteps) {
    const setsRequire = block.includes(REQUIRE_VAR);
    for (const script of npmScriptsIn(block)) {
      const command = scripts[script];
      if (command === undefined) {
        violations.push(
          `ci.yml runs \`npm run ${script}\` against a Postgres service, but package.json declares no `
            + `such script — the step would fail on invocation, not on a proof.`,
        );
        continue;
      }
      const filters = vitestFilters(command);
      if (setsRequire || command.includes(REQUIRE_VAR)) requiredSomewhere = true;
      for (const file of proofFiles) {
        if (filterSelects(filters, file)) covered.set(file, script);
      }
    }
  }

  for (const file of proofFiles) {
    if (!covered.has(file)) {
      violations.push(
        `${file} never runs in CI: no step that provides ${URL_VAR} selects it. It will report as `
          + "SKIPPED in the default suite, which reads as green — the exact failure ADR-0028 §3.1 records.",
      );
    }
  }

  if (!requiredSomewhere) {
    violations.push(
      `no CI step that provides ${URL_VAR} also sets ${REQUIRE_VAR} — dropping the URL from that step `
        + "would put every proof back to silently skipping instead of failing.",
    );
  }

  for (const file of proofFiles) {
    const source = sources[file];
    if (source === undefined) {
      violations.push(`${file} could not be read, so its gate cannot be checked.`);
      continue;
    }
    if (!source.includes(SHARED_GATE)) {
      violations.push(
        `${file} does not gate through ${SHARED_GATE}() — a private \`describe.skip\` gate is how a `
          + `proof goes quiet without ${REQUIRE_VAR} ever getting a say.`,
      );
    }
  }

  return violations;
}
