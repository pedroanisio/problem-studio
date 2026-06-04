// Webhook subscription seeding — persists spec-declared subscriptions into the
// webhook_subscriptions table, resolving the destination URL and signing secret
// from environment variables. Idempotent: re-running upserts by subscription
// name. Subscriptions whose URL/secret env vars are unset are skipped (logged),
// so a deploy without webhook config simply registers no subscriptions.
import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import { db } from "../db.js";
import { webhookSubscriptions } from "../db/schema.js";
import { log } from "../middleware/observability.js";

export interface DeclaredWebhookSubscription {
  readonly name: string;
  readonly events: readonly string[];
  readonly signatureScheme: "hmac_sha256" | "hmac_sha512";
  readonly retryPolicy: {
    readonly maxAttempts: number;
    readonly backoff: string;
    readonly initialDelay?: string;
    readonly maxDelay?: string;
  };
  readonly description?: string;
  readonly urlEnvVar: string;
  readonly secretEnvVar: string;
}

// Spec-declared subscriptions. The spec declared none; runtime subscriptions are
// configured by adding entries here (or seeding the table directly). The relay
// works for any rows present in webhook_subscriptions regardless of this list.
export const DECLARED_WEBHOOK_SUBSCRIPTIONS: readonly DeclaredWebhookSubscription[] = [] as const;

/** Upsert every declared subscription whose URL+secret env vars are present. */
export async function seedWebhookSubscriptions(): Promise<void> {
  for (const sub of DECLARED_WEBHOOK_SUBSCRIPTIONS) {
    const url = process.env[sub.urlEnvVar];
    const secret = process.env[sub.secretEnvVar];
    if (!url || !secret) {
      log.warn(
        { subscription: sub.name, urlEnvVar: sub.urlEnvVar, secretEnvVar: sub.secretEnvVar },
        "webhook subscription skipped: URL/secret env var unset",
      );
      continue;
    }
    const now = new Date();
    const events = [...sub.events];
    const existing = await db
      .select()
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.name, sub.name))
      .limit(1);
    if (existing.length > 0) {
      await db
        .update(webhookSubscriptions)
        .set({ url, secret, events, signatureScheme: sub.signatureScheme, active: true, updatedAt: now })
        .where(eq(webhookSubscriptions.name, sub.name));
    } else {
      await db.insert(webhookSubscriptions).values({
        id: randomUUID(),
        name: sub.name,
        url,
        secret,
        events,
        signatureScheme: sub.signatureScheme,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    log.info({ subscription: sub.name, events }, "webhook subscription registered");
  }
}
