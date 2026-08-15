// The gate every real-Postgres proof suite runs behind — one implementation,
// because four copies of a gate are four chances for one of them to be wrong in
// a way nothing reports.
//
// ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
//
// Each suite used to spell its own gate: `const suite = realPostgresUrl ?
// describe : describe.skip`. Without REAL_POSTGRES_DATABASE_URL the suites do
// not fail — they report as SKIPPED, and a skipped proof is indistinguishable
// from a passing one in every summary line anybody actually reads. ADR-0028 §3.1
// records two thirds of the adversarial suite silently disabling itself this
// way during development; the line read `12 passed | 11 skipped` and looked
// healthy.
//
// Skipping is still the right default for a developer without a database. What
// is not right is skipping in a pipeline that was configured to prove these.
// So the gate takes a second input:
//
//   REQUIRE_REAL_POSTGRES=1  →  "a database was promised here"
//
// With it set and no URL, the suite FAILS instead of skipping. CI sets both on
// the same step, so the two ways CI can lose these proofs are now:
//
//   * drop the URL          → the suites fail loudly (this file)
//   * drop the whole step   → test/architecture/postgres-proofs-run-in-ci.test.ts
//                             fails in the DEFAULT suite (no database needed)
//
// A guard that can silently not run is the failure mode this repo's plan was
// written to remove. It should not be the one left in the pipeline.
import { describe, it } from "vitest";

export const realPostgresUrl = process.env.REAL_POSTGRES_DATABASE_URL;

/** Set by the CI step that provides a Postgres service. Turns a skip into a failure. */
export const requiresRealPostgres = process.env.REQUIRE_REAL_POSTGRES === "1";

/**
 * The gate's decision, as a pure function of its two inputs — so the three-way
 * behaviour is unit-tested rather than asserted about by prose. `describe`
 * cannot be called from inside a test, which is why the decision is separable
 * from the declaration below.
 */
export function realPostgresGate(url: string | undefined, required: boolean): "run" | "skip" | "fail" {
  if (url) return "run";
  return required ? "fail" : "skip";
}

/**
 * Declare a suite that needs a real Postgres.
 *
 * - URL present                      → runs.
 * - URL absent, not required         → skips (a developer without a database).
 * - URL absent, REQUIRE_REAL_POSTGRES=1 → fails, naming what is missing.
 */
export function describeRealPostgres(name: string, factory: () => void): void {
  const decision = realPostgresGate(realPostgresUrl, requiresRealPostgres);
  if (decision === "run") {
    describe(name, factory);
    return;
  }
  if (decision === "fail") {
    describe(name, () => {
      it("must run here — REQUIRE_REAL_POSTGRES=1 promised a database", () => {
        throw new Error(
          `${name} was required to run but REAL_POSTGRES_DATABASE_URL is unset. `
            + "REQUIRE_REAL_POSTGRES=1 means a Postgres service was configured for this step, so a "
            + "skip here is a broken pipeline, not an absent developer database. Set the URL or drop "
            + "REQUIRE_REAL_POSTGRES — but do not let this proof report as skipped.",
        );
      });
    });
    return;
  }
  describe.skip(name, factory);
}
