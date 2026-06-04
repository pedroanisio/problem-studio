// End-to-end event-relay test (PALS's LAW: prove the outbox + webhook relay are
// real, not stubs). A CRUD write must enqueue a durable outbox row, and the
// worker must sign + POST it to a matching active subscription, record the
// delivery, and mark the event published.
//
// NOTE: the worker is dynamically imported AFTER getRouteHarness() so its `db`
// resolves to the harness's injected pg-mem pool (db.js binds the pool at module
// load; a static top-level import would bind the default pool before the harness
// runs).
import http from "node:http";
import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it } from "vitest";

import { getRouteHarness } from "../_helpers/httpHarness.js";

const auth = (jwt: string) => ({ "x-tenant": "tenant-A", authorization: "Bearer " + jwt });

interface Received {
  signature: string | undefined;
  body: string;
}

async function startSink(): Promise<{ url: string; received: Received[]; close: () => Promise<void> }> {
  const received: Received[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ signature: req.headers["x-webhook-signature"] as string | undefined, body });
      res.statusCode = 200;
      res.end("ok");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}/hook`,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let cleanup: (() => Promise<void>) | null = null;
afterAll(async () => {
  if (cleanup) await cleanup();
});

describe("event relay (transactional outbox + webhook delivery)", () => {
  it("a CRUD create enqueues an event the worker signs, POSTs, records, and marks published", async () => {
    const { app, pool, signTestJwt } = await getRouteHarness();
    const { dispatchPendingEvents } = await import("../../src/generated/webhooks/worker.js");
    const jwt = await signTestJwt({
      tenant_id: "test-tenant_id",
      role: "researcher",
      roles: ["researcher", "admin"],
      sub: "relay",
    });

    const sink = await startSink();
    const subId = randomUUID();
    const subName = "relay-test-" + subId;
    await pool.query(
      `INSERT INTO "webhook_subscriptions"
        ("id","name","url","secret","events","signature_scheme","active","created_at","updated_at")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [subId, subName, sink.url, "whsec_test", ["ProblemCreated"], "hmac_sha256", true,
        new Date().toISOString(), new Date().toISOString()],
    );
    // Deactivate this subscription after the test so later files' (undispatched)
    // events never target a closed sink.
    cleanup = async () => {
      await pool.query(`UPDATE "webhook_subscriptions" SET "active" = false WHERE "id" = $1`, [subId]);
      await sink.close();
    };

    const created = await app.inject({
      method: "POST",
      url: "/problems",
      headers: auth(jwt),
      payload: { title: "Relay", domain: "d", target: "t" },
    });
    expect(created.statusCode, created.body).toBe(201);

    // The write enqueued a pending outbox row.
    const pending = await pool.query(
      `SELECT * FROM "events_outbox" WHERE "event_name" = $1 AND "status" = 'pending'`,
      ["ProblemCreated"],
    );
    expect(pending.rows.length).toBeGreaterThan(0);

    // Drain the outbox.
    const summary = await dispatchPendingEvents();
    expect(summary.published).toBeGreaterThan(0);

    // The sink received a signed POST.
    expect(sink.received.length).toBeGreaterThan(0);
    expect(sink.received[0].signature).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(JSON.parse(sink.received[0].body).event).toBe("ProblemCreated");

    // A delivery was recorded and the event is now published.
    const delivered = await pool.query(`SELECT * FROM "webhook_deliveries" WHERE "status" = 'delivered'`);
    expect(delivered.rows.length).toBeGreaterThan(0);
    const published = await pool.query(
      `SELECT * FROM "events_outbox" WHERE "event_name" = $1 AND "status" = 'published'`,
      ["ProblemCreated"],
    );
    expect(published.rows.length).toBeGreaterThan(0);
  });
});
