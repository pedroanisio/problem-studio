// SPECFORGE:GENERATED — outbox stub (production profile)
// The production profile does not provision an events_outbox table; this stub keeps
// the import contract stable so handlers compile, and logs the would-be event.
// G4: payloads are redacted against the PII registry before logging — pino's
// own redact paths are also configured (see observability.ts) but explicit
// redaction here makes the contract auditable independently of logger config.
import { log } from "./middleware/observability.js";
import { redact } from "./piiRegistry.js";


export async function enqueueEvent(name: string, payload: Record<string, unknown>, tenantId: string | null) {
  log.info({ event: name, tenantId, payload: redact(payload) }, "outbox.enqueue (production stub)");

}
