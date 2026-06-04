// SPECFORGE:GENERATED — webhook seed stub
export interface DeclaredWebhookSubscription {
  readonly name: string;
  readonly events: readonly string[];
  readonly signatureScheme: "hmac_sha256" | "hmac_sha512";
  readonly retryPolicy: {
    readonly maxAttempts: number;
    readonly backoff: string;
    // The spec's retry_policy may omit initialDelay/maxDelay; the dispatcher
    // falls back to a 1s floor (parseDurationMs returns 0 → max with 1000).
    readonly initialDelay?: string;
    readonly maxDelay?: string;
  };
  readonly description?: string;
  readonly urlEnvVar: string;
  readonly secretEnvVar: string;
}

export const DECLARED_WEBHOOK_SUBSCRIPTIONS: readonly DeclaredWebhookSubscription[] = [] as const;

export async function seedWebhookSubscriptions(): Promise<void> {
  // Stub profile: subscriptions are declared, but no DB-backed dispatcher exists.
}
