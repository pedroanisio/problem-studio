import { describe, expect, it } from "vitest";

import { ERROR_REGISTRY } from "../../src/generated/errors.js";

/**
 * Batch A3 — the doc-drift guard checked documented PORTS against
 * docker-compose but never documented STATUS CODES against the error registry.
 * That blind spot let `.env.example` and the product-tiering doc both promise
 * 503 for an unconfigured triple store while the code returned 501, for as long
 * as anyone had been reading either file.
 *
 * The registry is the single source of truth: a doc that pairs an `ER:*` code
 * with a status must use the status that class actually carries.
 */

const GUARD = "../../scripts/check-doc-drift.mjs";

describe("documented error status codes are checked against the registry", () => {
  it("accepts a doc whose ER:*/status pairs match the registry", async () => {
    const { errorStatusProblems } = await import(GUARD);

    const problems = errorStatusProblems({
      file: "docs/ok.md",
      text: "| `ER:VAL` | `validation_failed` | 422 | no |\n| `ER:EXT` | `external_service_failed` | 502 | yes |",
      registry: ERROR_REGISTRY,
    });

    expect(problems).toEqual([]);
  });

  it("rejects a doc that pairs an ER:* code with the wrong status", async () => {
    const { errorStatusProblems } = await import(GUARD);

    const problems = errorStatusProblems({
      file: "docs/bad.md",
      text: "| `ER:VAL` | `validation_failed` | 500 | no |",
      registry: ERROR_REGISTRY,
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("ER:VAL");
    expect(problems[0]).toContain("500");
    expect(problems[0]).toContain("422");
  });

  it("does not fire on prose that merely mentions a code near a number", async () => {
    const { errorStatusProblems } = await import(GUARD);

    const problems = errorStatusProblems({
      file: "docs/adr/0001.md",
      text: [
        "| **Rely on database FKs** | The hard-FK path produces opaque `500`s, so `ER:REF` must be a domain-layer check. |",
        "- **201:** the membership. Unique `(tenantId,userId)` → duplicate is `ER:DUP`.",
        "| Illegal state transition | `Errors.invalidStateTransition` | `ER:STATE` / 409 |",
      ].join("\n"),
      registry: ERROR_REGISTRY,
    });

    expect(problems).toEqual([]);
  });

  it("rejects a documented status that no registry class carries", async () => {
    const { errorStatusProblems } = await import(GUARD);

    const problems = errorStatusProblems({
      file: ".env.example",
      text: "# Leave FUSEKI_URL empty to run SQL-only; the SPARQL routes then return 503.",
      registry: ERROR_REGISTRY,
      claimedStatusContexts: [{ pattern: /FUSEKI_URL|triple store|SPARQL/i, errorClass: "not_implemented" }],
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("503");
    expect(problems[0]).toContain("501");
  });

  it("passes over the repository's real documentation set", async () => {
    const { checkErrorStatusDocs } = await import(GUARD);

    const problems = checkErrorStatusDocs(process.cwd());

    expect(problems, problems.join("\n")).toEqual([]);
  });
});
