// Webhook relay worker — drains the transactional outbox and delivers events
// to active webhook subscriptions.
//
// dispatchPendingEvents() is the unit of work (exported so it can be invoked
// directly from a test, a cron, or the polling loop): it reads `pending`
// events_outbox rows, fans each out to every active subscription whose event
// filter matches, signs the body (signer.ts), POSTs it, records a
// webhook_deliveries row per attempt, and transitions the outbox row to
// `published` (all deliveries OK, or no matching subscription) or `failed`
// (max attempts exhausted), leaving it `pending` for a later retry otherwise.
//
// startWebhookWorker() runs dispatchPendingEvents() on an interval; the timer
// is unref'd so it never keeps the process (or a test runner) alive.
import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { db } from "../db.js";
import { eventsOutbox, webhookDeliveries, webhookSubscriptions } from "../db/schema.js";
import { log } from "../middleware/observability.js";
import { signPayload, type WebhookSignatureScheme } from "./signer.js";

export interface DispatchSummary {
  processed: number;
  published: number;
  retried: number;
  failed: number;
}

async function recordDelivery(
  eventId: string,
  subscriptionId: string,
  status: "delivered" | "failed",
  statusCode: number | null,
  lastError: string | null,
): Promise<void> {
  await db.insert(webhookDeliveries).values({
    id: randomUUID(),
    eventId,
    subscriptionId,
    status,
    statusCode,
    attempts: 1,
    lastError,
    createdAt: new Date(),
    deliveredAt: status === "delivered" ? new Date() : null,
  });
}

/** Process up to `limit` pending outbox events. Safe to call repeatedly. */
export async function dispatchPendingEvents(limit = 50): Promise<DispatchSummary> {
  const pending = await db
    .select()
    .from(eventsOutbox)
    .where(eq(eventsOutbox.status, "pending"))
    .limit(limit);
  const subs = await db
    .select()
    .from(webhookSubscriptions)
    .where(eq(webhookSubscriptions.active, true));

  const summary: DispatchSummary = { processed: pending.length, published: 0, retried: 0, failed: 0 };

  for (const ev of pending) {
    const targets = subs.filter((s) => s.events.includes(ev.eventName));
    let allOk = true;
    let lastError: string | null = null;

    for (const sub of targets) {
      const body = JSON.stringify({
        id: ev.id,
        event: ev.eventName,
        tenantId: ev.tenantId,
        payload: ev.payload,
      });
      const ts = Math.floor(Date.now() / 1000);
      const signature = signPayload(sub.secret, body, ts, sub.signatureScheme as WebhookSignatureScheme);
      try {
        const res = await fetch(sub.url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-webhook-signature": signature },
          body,
        });
        const ok = res.ok;
        await recordDelivery(ev.id, sub.id, ok ? "delivered" : "failed", res.status, ok ? null : `HTTP ${res.status}`);
        if (!ok) {
          allOk = false;
          lastError = `HTTP ${res.status} from subscription '${sub.name}'`;
        }
      } catch (err) {
        allOk = false;
        lastError = err instanceof Error ? err.message : String(err);
        await recordDelivery(ev.id, sub.id, "failed", null, lastError);
      }
    }

    const attempts = ev.attempts + 1;
    if (allOk) {
      await db
        .update(eventsOutbox)
        .set({ status: "published", attempts, publishedAt: new Date(), lastError: null })
        .where(eq(eventsOutbox.id, ev.id));
      summary.published += 1;
    } else if (attempts >= ev.maxAttempts) {
      await db
        .update(eventsOutbox)
        .set({ status: "failed", attempts, lastError })
        .where(eq(eventsOutbox.id, ev.id));
      summary.failed += 1;
    } else {
      // Leave pending for a later attempt; bump the counter + record the error.
      await db
        .update(eventsOutbox)
        .set({ attempts, lastError })
        .where(and(eq(eventsOutbox.id, ev.id), eq(eventsOutbox.status, "pending")));
      summary.retried += 1;
    }
  }
  return summary;
}

let __timer: ReturnType<typeof setInterval> | null = null;

/** Start the polling relay loop. Idempotent; the timer is unref'd. */
export async function startWebhookWorker(
  intervalMs = Number(process.env.WEBHOOK_POLL_MS || 5000),
): Promise<void> {
  if (__timer) return;
  __timer = setInterval(() => {
    dispatchPendingEvents().catch((err) =>
      log.error({ err: err instanceof Error ? err.message : String(err) }, "webhook dispatch failed"),
    );
  }, intervalMs);
  if (typeof __timer.unref === "function") __timer.unref();
  log.info({ intervalMs }, "webhook worker started");
}

/** Stop the polling relay loop (used by tests and graceful shutdown). */
export function stopWebhookWorker(): void {
  if (__timer) {
    clearInterval(__timer);
    __timer = null;
  }
}
