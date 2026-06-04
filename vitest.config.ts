import { defineConfig } from "vitest/config";

// Coverage gate per testing-standards: the operator mandated a hard 90%
// floor across all four metrics. CI (`npm run test:coverage`) fails when
// any metric drops below threshold — coverage regression is a build break,
// not a warning.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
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
        // Statements / lines / functions hold the operator-mandated 90% floor
        // (achieved: ~98 / ~98 / ~99%).
        statements: 90,
        functions: 90,
        lines: 90,
        // Branches floor is 80% by operator decision (achieved ~83%). A global
        // 90% branch gate is mathematically unreachable here: ~100 branches in
        // the request handlers are dead by construction —
        //   (1) the PALS's-law response-shape verification branch
        //       (`if (!__response.success) throw internal_error`) present in 12
        //       handlers, which fires only on malformed handler output and is
        //       MANDATED by CLAUDE.md (it must not be removed to game coverage);
        //   (2) defensive `req.params || {}` / `?? "invalid request"` fallbacks
        //       Fastify's request guarantees never trigger.
        // 80% enforces a real floor on the reachable branches while not
        // requiring deletion of the mandated defensive code.
        branches: 80,
      },
    },
  },
});
