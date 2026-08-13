// Shared outbox-query helper for route suites (was pasted into four files).
import { eq } from "drizzle-orm";

import { eventsOutbox } from "../../src/generated/db/schema.js";

/**
 * Rows of one outbox event type. `db.js` is imported lazily: it binds its pool
 * at module load, and the harness injects the pg-mem pool only when
 * getRouteHarness() boots the app.
 */
export async function outboxEvents(name: string): Promise<Array<Record<string, any>>> {
  const { currentDb } = await import("../../src/generated/db.js");
  const rows = await (currentDb().select().from(eventsOutbox) as any).where(eq(eventsOutbox.eventName, name));
  return rows as Array<Record<string, any>>;
}
