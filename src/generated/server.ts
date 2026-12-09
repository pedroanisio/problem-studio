// Server entrypoint

import { migrate } from "drizzle-orm/node-postgres/migrator";

import { buildApp } from "./buildApp.js";
import { db } from "./db.js";
import { log } from "./middleware/observability.js";
import { seedWebhookSubscriptions } from "./webhooks/seed.js";
import { startWebhookWorker } from "./webhooks/worker.js";
import { startReconcileWorker } from "../application/frame/reconcile-worker.js";
import { assertDeploymentSecrets, UnsafeDeploymentSecretsError } from "../application/auth/deployment-secrets.js";

// Refuse to boot with a published or malformed secret, before anything touches
// the database or opens a port. See deployment-secrets.ts for why this lives in
// the server rather than only in the tunnel preflight.
try {
  assertDeploymentSecrets(process.env);
} catch (err) {
  if (err instanceof UnsafeDeploymentSecretsError) {
    log.fatal({ problems: err.problems }, err.message);
    process.exit(1);
  }
  throw err;
}

// Apply pending migrations before anything touches the schema. Uses the
// drizzle-orm migrator (a production dependency) — NOT drizzle-kit, which is a
// dev dependency pruned from the runtime image. The `drizzle/` folder is copied
// into the image (see Dockerfile). Set RUN_MIGRATIONS=false to skip (e.g. when a
// separate migration job owns the schema).
if (process.env.RUN_MIGRATIONS !== "false") {
  log.info("running database migrations");
  await migrate(db, { migrationsFolder: "./drizzle" });
  log.info("database migrations applied");
}

const app = await buildApp({ log });

// Event relay: register configured webhook subscriptions, then start the
// outbox-draining delivery loop. Both run after migrations so their tables exist.
await seedWebhookSubscriptions();
await startWebhookWorker();
// ADR-0030 (A10): "periodically revalidates broadly" made true. OFF unless the
// operator sets RECONCILE_WORKER_ENABLED — a background process that can mutate
// a ledger is not something a deployment should acquire by upgrading.
await startReconcileWorker();

const port = Number(process.env.PORT || 8080);
app.listen({ host: "0.0.0.0", port }).then(() => {
  log.info({ port }, "server listening");
});
