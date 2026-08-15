// Finding #1 of the drift-risk map, closed in the default suite.
//
// 55 assertions across four real-Postgres proof suites never ran in CI — and
// did not fail there, because a gated suite reports as SKIPPED. The pipeline
// stood up a Postgres 16 service and pointed one file at it.
//
// The fix has two halves and this file is the one that runs everywhere:
//
//   * test/_helpers/real-postgres.ts makes a MISSING URL fail when the step
//     promised a database (REQUIRE_REAL_POSTGRES=1);
//   * this guard makes a MISSING STEP fail, with no database of its own.
//
// The second half is the one that matters, because the first can be removed by
// deleting the thing that sets it. This one reads ci.yml.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  postgresProofWiringViolations,
  vitestFilters,
  workflowSteps,
} from "../_helpers/ci-postgres-wiring.js";
import { realPostgresGate } from "../_helpers/real-postgres.js";

const INTEGRATION_DIR = join("test", "integration");

function proofFiles(): string[] {
  return readdirSync(INTEGRATION_DIR)
    .filter((entry) => entry.endsWith(".postgres.test.ts"))
    .map((entry) => `${INTEGRATION_DIR}/${entry}`)
    .sort();
}

function liveInputs() {
  const files = proofFiles();
  return {
    workflow: readFileSync(join(".github", "workflows", "ci.yml"), "utf8"),
    scripts: (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }).scripts,
    proofFiles: files,
    sources: Object.fromEntries(files.map((file) => [file, readFileSync(file, "utf8")])),
  };
}

// A workflow that is correct, used as the base every broken variant deviates
// from — so each case below proves ONE rule, not "something is wrong".
const SOUND_WORKFLOW = `
jobs:
  verify:
    steps:
      - uses: actions/checkout@v4
      - name: Tests + coverage gate
        run: npm run test:coverage
      - name: Real Postgres proofs
        run: npm run test:postgres
        env:
          REQUIRE_REAL_POSTGRES: "1"
          REAL_POSTGRES_DATABASE_URL: postgres://postgres:postgres@localhost:5432/problem_studio
`;
const SOUND_SCRIPTS = {
  "test:coverage": "vitest run --coverage",
  "test:postgres": "vitest run test/integration",
};
const FAKE_FILES = ["test/integration/a.postgres.test.ts", "test/integration/b.postgres.test.ts"];
const FAKE_SOURCES = Object.fromEntries(
  FAKE_FILES.map((file) => [file, `describeRealPostgres("proof", () => {});`]),
);

describe("the CI-wiring rules bite", () => {
  it("passes a sound workflow (a guard that cannot pass proves nothing either)", () => {
    expect(
      postgresProofWiringViolations({
        workflow: SOUND_WORKFLOW,
        scripts: SOUND_SCRIPTS,
        proofFiles: FAKE_FILES,
        sources: FAKE_SOURCES,
      }),
    ).toEqual([]);
  });

  it("flags a pipeline with no Postgres service at all", () => {
    const violations = postgresProofWiringViolations({
      workflow: "jobs:\n  verify:\n    steps:\n      - run: npm run test:coverage\n",
      scripts: SOUND_SCRIPTS,
      proofFiles: FAKE_FILES,
      sources: FAKE_SOURCES,
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("no CI step sets REAL_POSTGRES_DATABASE_URL");
  });

  it("flags the exact regression that existed: one file selected, the rest silently skipped", () => {
    // This is `test:postgres-rls` — the step that shipped, and the reason the
    // adversarial, backstop, race and provenance proofs were inert.
    const violations = postgresProofWiringViolations({
      workflow: SOUND_WORKFLOW.replace("npm run test:postgres", "npm run test:postgres-rls"),
      scripts: { ...SOUND_SCRIPTS, "test:postgres-rls": "vitest run test/integration/a.postgres.test.ts" },
      proofFiles: FAKE_FILES,
      sources: FAKE_SOURCES,
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("test/integration/b.postgres.test.ts never runs in CI");
  });

  it("flags a step that provides a URL but does not require one", () => {
    const violations = postgresProofWiringViolations({
      workflow: SOUND_WORKFLOW.replace('          REQUIRE_REAL_POSTGRES: "1"\n', ""),
      scripts: SOUND_SCRIPTS,
      proofFiles: FAKE_FILES,
      sources: FAKE_SOURCES,
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("also sets REQUIRE_REAL_POSTGRES");
  });

  it("flags a CI step invoking a script package.json does not declare", () => {
    const violations = postgresProofWiringViolations({
      workflow: SOUND_WORKFLOW.replace("npm run test:postgres", "npm run test:postgres-all"),
      scripts: SOUND_SCRIPTS,
      proofFiles: FAKE_FILES,
      sources: FAKE_SOURCES,
    });
    expect(violations.some((v) => v.includes("package.json declares no such script"))).toBe(true);
  });

  it("flags a proof suite carrying its own silent-skip gate", () => {
    const violations = postgresProofWiringViolations({
      workflow: SOUND_WORKFLOW,
      scripts: SOUND_SCRIPTS,
      proofFiles: FAKE_FILES,
      sources: {
        ...FAKE_SOURCES,
        "test/integration/b.postgres.test.ts": "const suite = url ? describe : describe.skip;",
      },
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("does not gate through describeRealPostgres()");
  });

  it("reads a step's env block and its run line as one unit", () => {
    const steps = workflowSteps(SOUND_WORKFLOW);
    const dbStep = steps.find((step) => step.includes("REAL_POSTGRES_DATABASE_URL"));
    expect(dbStep).toBeDefined();
    expect(dbStep).toContain("npm run test:postgres");
  });

  it("reads vitest filters and ignores flags and env prefixes", () => {
    expect(vitestFilters("REQUIRE_REAL_POSTGRES=1 vitest run test/integration")).toEqual(["test/integration"]);
    expect(vitestFilters("vitest run --coverage")).toEqual([]);
    expect(vitestFilters("node scripts/check-environment.mjs")).toEqual([]);
  });
});

describe("the suite gate turns a promised database into a failure", () => {
  // The half of the fix that lives inside the suites. Skipping stays right for a
  // developer without a database; it is wrong in a step that stood one up.
  it("runs when a URL is present, whether or not one was required", () => {
    expect(realPostgresGate("postgres://localhost/x", false)).toBe("run");
    expect(realPostgresGate("postgres://localhost/x", true)).toBe("run");
  });

  it("skips for a developer with no database", () => {
    expect(realPostgresGate(undefined, false)).toBe("skip");
  });

  it("FAILS when the step promised a database and none arrived", () => {
    // ADR-0028 §3.1: the summary line read `12 passed | 11 skipped` and looked
    // healthy while two thirds of an adversarial suite did nothing.
    expect(realPostgresGate(undefined, true)).toBe("fail");
    expect(realPostgresGate("", true)).toBe("fail");
  });
});

describe("the live pipeline runs every real-Postgres proof", () => {
  it("selects every *.postgres.test.ts from a step that provides a database", () => {
    expect(postgresProofWiringViolations(liveInputs())).toEqual([]);
  });

  it("has proof suites to guard in the first place", () => {
    // Guards over a discovered set fail open when the set empties. If the naming
    // convention changes, this fails rather than passing vacuously forever.
    expect(proofFiles().length).toBeGreaterThanOrEqual(4);
  });
});
