// Unit tests for the observability module: Prometheus Counter/Histogram
// primitives, the registry + text exposition, the no-op tracer, request-id
// propagation, and the Fastify instrumentation hooks (incl. status-class
// bucketing and the /metrics endpoint).
import { describe, it, expect, beforeEach } from "vitest";
import {
  Counter,
  Histogram,
  metrics,
  metricsText,
  METRICS_CONTENT_TYPE,
  tracer,
  setTracer,
  readRequestId,
  instrumentRequests,
  mountMetricsEndpoint,
  spanName,
  LOGGER_REDACT_PATHS,
  PII_FIELD_NAMES,
  type Tracer,
} from "../../src/generated/middleware/observability.js";

beforeEach(() => metrics.__reset());

describe("PII redaction configuration", () => {
  it("derives logger redaction paths from the PII registry", () => {
    expect(PII_FIELD_NAMES).toEqual(["email", "organization", "credentials", "notes"]);
    for (const field of PII_FIELD_NAMES) {
      expect(LOGGER_REDACT_PATHS).toContain(field);
      expect(LOGGER_REDACT_PATHS).toContain(`*.${field}`);
      expect(LOGGER_REDACT_PATHS).toContain(`payload.${field}`);
      expect(LOGGER_REDACT_PATHS).toContain(`req.body.${field}`);
    }
  });
});

describe("Counter", () => {
  it("accumulates per label set and renders exposition text", () => {
    const c = new Counter("c_total", "help");
    c.inc({ a: "1" });
    c.inc({ a: "1" }, 2); // existing series branch
    c.inc({ a: "2" }); // new series branch
    expect(c.get({ a: "1" })).toBe(3);
    expect(c.get({ a: "missing" })).toBe(0);
    const text = c.toText();
    expect(text).toContain("# TYPE c_total counter");
    expect(text).toContain('c_total{a="1"} 3');
  });
  it("escapes backslashes and quotes in label values", () => {
    const c = new Counter("c_total", "help");
    c.inc({ a: 'x"\\y' });
    expect(c.toText()).toContain('a="x\\"\\\\y"');
  });
});

describe("Histogram", () => {
  it("buckets observations and renders cumulative + +Inf series", () => {
    const h = new Histogram("h_seconds", "help");
    h.observe(0.001); // first bucket
    h.observe(0.2); // a middle bucket (existing-entry path)
    h.observe(100); // beyond the largest bucket → only count/sum, no bucket
    expect(h.count()).toBe(3);
    const text = h.toText();
    expect(text).toContain("# TYPE h_seconds histogram");
    expect(text).toContain('h_seconds_bucket{le="+Inf"} 3');
    expect(text).toContain("h_seconds_count 3");
    expect(text).toContain("h_seconds_sum");
  });
  it("count is 0 for an unobserved label set", () => {
    expect(new Histogram("h", "help").count({ x: "y" })).toBe(0);
  });
});

describe("metrics registry", () => {
  it("returns idempotent application counters/histograms by name", () => {
    const c1 = metrics.counter("app_c", "h");
    const c2 = metrics.counter("app_c", "h");
    expect(c1).toBe(c2);
    const h1 = metrics.histogram("app_h", "h");
    const h2 = metrics.histogram("app_h", "h");
    expect(h1).toBe(h2);
  });
  it("metricsText renders the built-in and application series", () => {
    metrics.counter("app_c", "h").inc();
    metrics.histogram("app_h", "h").observe(0.01);
    const text = metricsText();
    expect(text).toContain("http_requests_total");
    expect(text).toContain("http_request_duration_seconds");
    expect(text).toContain("app_c");
    expect(text).toContain("app_h");
  });
});

describe("tracer", () => {
  it("default no-op span supports the OTel-subset surface", () => {
    const span = tracer().startSpan("op");
    expect(span.setAttribute("k", "v")).toBe(span); // chainable
    expect(() => span.end()).not.toThrow();
  });
  it("setTracer swaps in a custom tracer", () => {
    const custom: Tracer = { startSpan: () => ({ setAttribute() { return this; }, end() {} }) };
    setTracer(custom);
    expect(tracer()).toBe(custom);
    // restore the default to avoid leaking into other assertions
    setTracer({ startSpan: () => ({ setAttribute() { return this; }, end() {} }) });
  });
});

describe("spanName", () => {
  it("joins op kind and op", () => {
    expect(spanName("command", "CreateProblem")).toBe("command.CreateProblem");
  });
});

describe("readRequestId", () => {
  it("uses a provided x-request-id header", () => {
    expect(readRequestId({ method: "GET", url: "/", headers: { "x-request-id": "rid-1" } })).toBe("rid-1");
  });
  it("caches the id for a given request object", () => {
    const req = { method: "GET", url: "/", headers: {} };
    const first = readRequestId(req);
    expect(readRequestId(req)).toBe(first);
  });
  it("mints a fresh id when the header is absent", () => {
    const id = readRequestId({ method: "GET", url: "/", headers: {} });
    expect(typeof id).toBe("string");
    expect(id.length).toBeGreaterThan(0);
  });
  it("ignores an over-long header value and mints a fresh id", () => {
    const id = readRequestId({ method: "GET", url: "/", headers: { "x-request-id": "x".repeat(300) } });
    expect(id).not.toBe("x".repeat(300));
  });
});

describe("instrumentRequests + status classes", () => {
  function fakeApp() {
    const hooks: Record<string, Function> = {};
    const routes: Record<string, Function> = {};
    return {
      app: {
        addHook: (name: string, fn: Function) => { hooks[name] = fn; },
        get: (path: string, fn: Function) => { routes[path] = fn; },
      } as any,
      hooks,
      routes,
    };
  }

  it("records a counter + duration per response and classifies status", async () => {
    const { app, hooks } = fakeApp();
    instrumentRequests(app);
    const reply = { statusCode: 200, header: () => {} };
    const cases: Array<[number, string]> = [[100, "1xx"], [201, "2xx"], [301, "3xx"], [404, "4xx"], [503, "5xx"]];
    for (const [code, cls] of cases) {
      const req: any = { method: "get", url: "/x", routeOptions: { url: "/x" }, headers: {} };
      await hooks.onRequest(req);
      await hooks.preHandler(req, reply);
      await hooks.onResponse(req, { statusCode: code, header: () => {} });
      expect(metrics.requestsTotal.get({ method: "GET", route: "/x", status_class: cls, tenant_id: "none" })).toBe(1);
    }
  });

  it("falls back through routerPath and url for the route label", async () => {
    const { app, hooks } = fakeApp();
    instrumentRequests(app);
    const req: any = { method: "GET", routerPath: "/rp", url: "/u", headers: {} };
    await hooks.onResponse(req, { statusCode: 200, header: () => {} });
    expect(metrics.requestsTotal.get({ method: "GET", route: "/rp", status_class: "2xx", tenant_id: "none" })).toBe(1);
  });

  it("labels request metrics with the resolved tenant id", async () => {
    const { app, hooks } = fakeApp();
    instrumentRequests(app);
    const req: any = {
      method: "post",
      url: "/problems",
      routeOptions: { url: "/problems" },
      headers: {},
      tenant: { tenantId: "tenant-A" },
      auth: { tenantId: "tenant-A" },
    };

    await hooks.onRequest(req);
    await hooks.onResponse(req, { statusCode: 201, header: () => {} });

    expect(metrics.requestsTotal.get({
      method: "POST",
      route: "/problems",
      status_class: "2xx",
      tenant_id: "tenant-A",
    })).toBe(1);
    expect(metrics.requestDurationS.count({
      method: "POST",
      route: "/problems",
      status_class: "2xx",
      tenant_id: "tenant-A",
    })).toBe(1);
  });

  it("uses a stable tenant label for public routes", async () => {
    const { app, hooks } = fakeApp();
    instrumentRequests(app);
    const req: any = { method: "GET", url: "/healthz", routeOptions: { url: "/healthz" }, headers: {} };

    await hooks.onResponse(req, { statusCode: 200, header: () => {} });

    expect(metrics.requestsTotal.get({
      method: "GET",
      route: "/healthz",
      status_class: "2xx",
      tenant_id: "none",
    })).toBe(1);
  });
});

describe("mountMetricsEndpoint", () => {
  it("serves the registry text with the Prometheus content type", async () => {
    const routes: Record<string, Function> = {};
    const app: any = { addHook() {}, get: (p: string, fn: Function) => { routes[p] = fn; } };
    mountMetricsEndpoint(app, "/metrics");
    let ct = "";
    const out = await routes["/metrics"]({}, { type: (c: string) => { ct = c; }, send: () => {} });
    expect(ct).toBe(METRICS_CONTENT_TYPE);
    expect(out).toContain("http_requests_total");
  });
});
