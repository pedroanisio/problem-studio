import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENTITIES } from "../../src/application/crud/entities.js";

describe("CRUD resource documentation drift", () => {
  it("keeps public CRUD resource docs aligned with the live entity registry", async () => {
    const { checkCrudResourceDocs, CRUD_INVENTORY_DOC } = await import("../../scripts/check-doc-drift.mjs");

    const problems = checkCrudResourceDocs({
      inventoryText: readFileSync(CRUD_INVENTORY_DOC, "utf8"),
      reconciliationText: readFileSync("docs/history/frame-core-reconciliation.md", "utf8"),
      resources: ENTITIES.map((entity) => entity.resource),
    });

    expect(problems).toEqual([]);
  });

  it("fails on the previous stale 20/15-resource documentation drift", async () => {
    const { checkCrudResourceDocs } = await import("../../scripts/check-doc-drift.mjs");
    const resources = ENTITIES.map((entity) => entity.resource);

    const problems = checkCrudResourceDocs({
      inventoryText: "Resources (20): `problems`, `agents`.\nEach operation runs the production middleware chain",
      reconciliationText: "registry for all 15 entities\n5 verbs × 15 entities",
      resources,
    });

    expect(problems).toEqual(
      expect.arrayContaining([
        "docs/reference/http-api.md: CRUD resource count is 20, expected 46",
        expect.stringContaining("docs/reference/http-api.md: CRUD resource list does not match"),
        "docs/history/frame-core-reconciliation.md: missing 'registry for all 46 entities'",
        "docs/history/frame-core-reconciliation.md: missing '5 verbs × 46 entities'",
      ]),
    );
  });
});
