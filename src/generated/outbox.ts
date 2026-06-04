// Transactional outbox — durable event persistence.
//
// enqueueEvent() inserts a row into events_outbox. Pass the active transaction
// (`tx`) to make the event atomic with the aggregate write (the canonical
// transactional-outbox pattern); it defaults to the shared `db` for callers
// that enqueue outside a transaction. The webhook worker (webhooks/worker.ts)
// relays pending rows to subscriptions.
//
// G4: payloads are redacted against the PII registry before the audit log line;
// the stored payload is the full event body (internal, consumed by the relay).
import { randomUUID } from "node:crypto";

import { db } from "./db.js";
import { eventsOutbox } from "./db/schema.js";
import { log } from "./middleware/observability.js";
import { redact } from "./piiRegistry.js";

/** Minimal structural type for "something you can .insert() through" (db or a tx). */
type Inserter = Pick<typeof db, "insert">;

/**
 * Persist a domain event to the outbox. Returns the new outbox row id.
 *
 * @param name     event name (e.g. "ProblemCreated")
 * @param payload  event body (stored as jsonb)
 * @param tenantId owning tenant, or null
 * @param tx       optional transaction handle for an atomic enqueue
 */
export async function enqueueEvent(
  name: string,
  payload: Record<string, unknown>,
  tenantId: string | null,
  tx: Inserter = db,
): Promise<string> {
  const id = randomUUID();
  log.info({ event: name, tenantId, eventId: id, payload: redact(payload) }, "outbox.enqueue");
  await tx.insert(eventsOutbox).values({
    id,
    eventName: name,
    payload,
    tenantId: tenantId ?? null,
    status: "pending",
    attempts: 0,
    maxAttempts: 5,
    createdAt: new Date(),
  });
  return id;
}
