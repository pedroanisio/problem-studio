import { afterEach, describe, expect, it, vi } from "vitest";
import { DataType } from "pg-mem";
import { sql } from "drizzle-orm";
import { createPgMemHarness } from "../_helpers/httpHarness.js";

describe("tenant-bound database context", () => {
  afterEach(() => {
    delete (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__;
    vi.resetModules();
  });

  it("binds currentDb to the active tenant transaction only inside withTenant", async () => {
    vi.resetModules();
    const { mem, pool } = createPgMemHarness({ seed: false });
    mem.public.registerFunction({
      name: "set_config",
      args: [DataType.text, DataType.text, DataType.bool],
      returns: DataType.text,
      implementation: (_name: string, value: string) => value,
    });
    (globalThis as { __SPECFORGE_POOL__?: unknown }).__SPECFORGE_POOL__ = pool;

    const { db, currentDb, withTenant } = await import("../../src/generated/db.js");
    expect(currentDb()).toBe(db);

    await withTenant("tenant-A", "researcher", async () => {
      expect(currentDb()).not.toBe(db);
      await currentDb().execute(sql`SELECT 1`);
    });

    expect(currentDb()).toBe(db);
  });
});
