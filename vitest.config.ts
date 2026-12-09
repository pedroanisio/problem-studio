import { defineConfig } from "vitest/config";

// Coverage gate per testing-standards: the operator mandated a hard 90%
// floor across all four metrics. CI (`npm run test:coverage`) fails when
// any metric drops below threshold — coverage regression is a build break,
// not a warning.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // The route harness (test/_helpers/httpHarness.ts) is built lazily inside the
    // FIRST test of each file — pg-mem plus every migration — and vitest isolates
    // modules per file, so every route file pays that bootstrap once, inside one
    // test's budget. It measures ~4.4 s in isolation against vitest's 5 s default,
    // so under full parallel load 4–18 route tests timed out per run, varying run
    // to run, while passing in isolation. The timeout is a hang detector, not a
    // correctness assertion; 20 s keeps it one while leaving the fixed bootstrap
    // cost ~4x headroom. Real-Postgres suites set their own beforeAll budgets.
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "text-summary", "html", "json-summary"],
      reportsDirectory: "coverage",
      include: ["src/**/*.ts"],
      exclude: [
        // Process entrypoint: binds a port and calls .listen(); exercised
        // by deployment, not unit tests. buildApp() (its testable core) is
        // covered via the HTTP harness.
        "src/generated/server.ts",
        // Declarative Drizzle schema: pgTable/pgEnum definitions plus index() and
        // check() callbacks that the ORM only invokes during migration
        // generation, never at runtime. v8 counts each callback as an uncovered
        // function, which is meaningless for a data-definition file (it has no
        // testable logic). Its correctness is enforced by drizzle-kit + the
        // round-trip route tests, not by unit coverage.
        "src/generated/db/schema.ts",
      ],
      thresholds: {
        // Operator-mandated hard 90% floor across all four metrics.
        statements: 90,
        functions: 90,
        lines: 90,
        branches: 90,
      },
    },
  },
});
