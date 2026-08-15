// observability: PII-redacted logger + Prometheus
// metrics + OpenTelemetry-compatible tracer surface.
//
// G13 closure: the prior emitter only produced a pino logger and a string
// helper. This module now ships:
//
//   - `metrics` — an in-process Prometheus registry with Counter +
//     Histogram primitives and `metricsText()` for the exposition format
//     (text/plain; version=0.0.4).
//     Reference: https://prometheus.io/docs/instrumenting/exposition_formats/
//   - `tracer` — a no-op tracer that matches the OpenTelemetry API
//     surface: `startSpan(name) -> Span`, `Span.setAttribute(k, v)`,
//     `Span.end()`. Application code can wire `@opentelemetry/api`
//     by importing the same surface from there; the no-op default never
//     crashes when the SDK is absent.
//     Reference: https://github.com/open-telemetry/opentelemetry-js-api
//   - `instrumentRequests(app)` — Fastify hook that increments a request
//     counter and observes a duration histogram per (tenant_id, method,
//     route, status_class) on every response.

import pino from "pino";
import { PII_FIELD_NAMES } from "../piiRegistry.js";

function loggerRedactPaths(fieldNames: readonly string[]): string[] {
  const paths = new Set<string>();
  for (const field of fieldNames) {
    paths.add(field);
    paths.add(`*.${field}`);
    paths.add(`payload.${field}`);
    paths.add(`payload.*.${field}`);
    paths.add(`req.body.${field}`);
    paths.add(`request.body.${field}`);
    paths.add(`body.${field}`);
  }
  return [...paths];
}

export const LOGGER_REDACT_PATHS: readonly string[] = loggerRedactPaths(PII_FIELD_NAMES);

export const log = pino({
  level: process.env.LOG_LEVEL || "info",
  redact: LOGGER_REDACT_PATHS.length > 0 ? { paths: [...LOGGER_REDACT_PATHS], censor: "[REDACTED]" } : undefined,
});

/**
 * ADR-0024 (A2): the DENOMINATOR for enforcement.
 *
 * A refusal count alone cannot say whether a gate is load-bearing or vestigial —
 * ten refusals mean one thing against a hundred writes and another against ten.
 * This counts writes SUBJECT to a gate, by outcome.
 *
 * Deliberately per-entity, not per-law: a write that passes five gates cannot
 * say which one "would have" fired, so a per-law denominator would be invented
 * rather than measured. `frame_law_refusals_total` carries the per-law signal;
 * this carries the volume it happened against.
 */
export function countGatedWrite(entity: string, outcome: "allowed" | "refused"): void {
  try {
    metrics
      .counter("frame_gated_writes_total", "Writes subject to a FRAME gate, by entity and outcome (ADR-0024).")
      .inc({ entity, outcome });
  } catch {
    // Telemetry observes the contract; it never shapes it.
  }
}

export function spanName(opKind: string, op: string) {
  return opKind + "." + op;
}

export { PII_FIELD_NAMES };

/* ---------- Metrics: Prometheus exposition format ---------- */

type Labels = Record<string, string>;

function fmtLabels(labels: Labels): string {
  const keys = Object.keys(labels).sort();
  if (keys.length === 0) return "";
  const parts = keys.map((k) => k + "=\"" + String(labels[k]).replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"");
  return "{" + parts.join(",") + "}";
}

function labelKey(labels: Labels): string {
  return fmtLabels(labels);
}

export class Counter {
  private readonly values = new Map<string, { labels: Labels; value: number }>();
  constructor(public readonly name: string, public readonly help: string) {}
  inc(labels: Labels = {}, by = 1): void {
    const key = labelKey(labels);
    const cur = this.values.get(key);
    if (cur) cur.value += by;
    else this.values.set(key, { labels: { ...labels }, value: by });
  }
  /** Test helper: read the cumulative value for a label set. */
  get(labels: Labels = {}): number {
    return this.values.get(labelKey(labels))?.value || 0;
  }
  /**
   * Every series, for callers that need to aggregate rather than look one up.
   *
   * A6's state view sums refusals per LAW across all its rules, which cannot be
   * done with `get()` without enumerating rule names — and a hand-kept list of
   * rule names beside the registry is exactly the drift this project removes.
   * Returns copies: a reader must not be able to mutate the counter.
   */
  series(): Array<{ labels: Labels; value: number }> {
    return [...this.values.values()].map((v) => ({ labels: { ...v.labels }, value: v.value }));
  }
  toText(): string {
    const lines: string[] = [];
    lines.push("# HELP " + this.name + " " + this.help);
    lines.push("# TYPE " + this.name + " counter");
    for (const v of this.values.values()) {
      lines.push(this.name + fmtLabels(v.labels) + " " + String(v.value));
    }
    return lines.join("\n");
  }
}

/**
 * Fixed-bucket histogram. Default bucket boundaries follow Prometheus's
 * recommendation for HTTP request durations in seconds.
 * https://prometheus.io/docs/practices/histograms/
 */
export class Histogram {
  // Default: 5ms .. 10s, doubling-ish.
  static readonly DEFAULT_BUCKETS_S: readonly number[] = [
    0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
  ];
  private readonly series = new Map<string, { labels: Labels; counts: number[]; sum: number; count: number }>();
  constructor(
    public readonly name: string,
    public readonly help: string,
    public readonly buckets: readonly number[] = Histogram.DEFAULT_BUCKETS_S,
  ) {}
  observe(value: number, labels: Labels = {}): void {
    const key = labelKey(labels);
    let entry = this.series.get(key);
    if (!entry) {
      entry = { labels: { ...labels }, counts: new Array(this.buckets.length).fill(0), sum: 0, count: 0 };
      this.series.set(key, entry);
    }
    // Per-bucket count: increment ONLY the smallest bucket boundary the
    // observation fits. `toText` then renders the cumulative form per the
    // Prometheus spec ("each bucket count is the count of observations
    // less than or equal to the upper bound").
    for (let i = 0; i < this.buckets.length; i++) {
      if (value <= this.buckets[i]) {
        entry.counts[i] += 1;
        break;
      }
    }
    entry.sum += value;
    entry.count += 1;
  }
  /** Test helper: total observation count for a label set. */
  count(labels: Labels = {}): number {
    return this.series.get(labelKey(labels))?.count || 0;
  }
  toText(): string {
    const lines: string[] = [];
    lines.push("# HELP " + this.name + " " + this.help);
    lines.push("# TYPE " + this.name + " histogram");
    for (const entry of this.series.values()) {
      let cumulative = 0;
      for (let i = 0; i < this.buckets.length; i++) {
        cumulative += entry.counts[i];
        const labels = { ...entry.labels, le: String(this.buckets[i]) };
        lines.push(this.name + "_bucket" + fmtLabels(labels) + " " + String(cumulative));
      }
      const inf = { ...entry.labels, le: "+Inf" };
      lines.push(this.name + "_bucket" + fmtLabels(inf) + " " + String(entry.count));
      lines.push(this.name + "_sum" + fmtLabels(entry.labels) + " " + String(entry.sum));
      lines.push(this.name + "_count" + fmtLabels(entry.labels) + " " + String(entry.count));
    }
    return lines.join("\n");
  }
}

class MetricsRegistry {
  readonly requestsTotal = new Counter(
    "http_requests_total",
    "Count of HTTP requests by tenant, method, route template, and status class.",
  );
  readonly requestDurationS = new Histogram(
    "http_request_duration_seconds",
    "HTTP request duration in seconds, by tenant, method, route template, and status class.",
  );
  readonly counters = new Map<string, Counter>();
  readonly histograms = new Map<string, Histogram>();
  /** Application-defined counter; idempotent on name. */
  counter(name: string, help: string): Counter {
    let c = this.counters.get(name);
    if (!c) {
      c = new Counter(name, help);
      this.counters.set(name, c);
    }
    return c;
  }
  /** Application-defined histogram; idempotent on name. */
  histogram(name: string, help: string, buckets?: readonly number[]): Histogram {
    let h = this.histograms.get(name);
    if (!h) {
      h = new Histogram(name, help, buckets);
      this.histograms.set(name, h);
    }
    return h;
  }
  /** Test helper: clear every series so unit tests are isolated. */
  __reset(): void {
    (this.requestsTotal as unknown as { values: Map<string, unknown> }).values.clear();
    (this.requestDurationS as unknown as { series: Map<string, unknown> }).series.clear();
    this.counters.clear();
    this.histograms.clear();
  }
}

export const metrics = new MetricsRegistry();

/** Render the full registry in Prometheus text exposition format. */
export function metricsText(): string {
  const parts: string[] = [];
  parts.push(metrics.requestsTotal.toText());
  parts.push(metrics.requestDurationS.toText());
  for (const c of metrics.counters.values()) parts.push(c.toText());
  for (const h of metrics.histograms.values()) parts.push(h.toText());
  return parts.join("\n") + "\n";
}

/** Prometheus exposition Content-Type per https://prometheus.io/docs/instrumenting/exposition_formats/ */
export const METRICS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";

/* ---------- OpenTelemetry-compatible tracer (no-op default) ---------- */

export interface Span {
  setAttribute(key: string, value: string | number | boolean): this;
  end(): void;
}

export interface Tracer {
  startSpan(name: string, attributes?: Record<string, string | number | boolean>): Span;
}

class NoopSpan implements Span {
  setAttribute(): this { return this; }
  end(): void { /* no-op */ }
}

class NoopTracer implements Tracer {
  startSpan(): Span { return new NoopSpan(); }
}

/**
 * Default tracer is the no-op. Application bootstrap can swap in a real
 * OpenTelemetry tracer via `setTracer` (e.g. one built from
 * `@opentelemetry/api` + an SDK exporter). The interface is intentionally
 * a strict subset of the OTel API so the swap is mechanical.
 */
let __tracer: Tracer = new NoopTracer();
export function tracer(): Tracer { return __tracer; }
export function setTracer(t: Tracer): void { __tracer = t; }

/* ---------- Fastify request instrumentation ---------- */

/**
 * Status class string (`2xx`/`4xx`/`5xx`) for low-cardinality labels.
 * Per-status-code histograms blow up cardinality; the class is sufficient
 * for SRE alerting (RED method: rate, errors, duration).
 */
function statusClass(status: number): string {
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  if (status >= 300) return "3xx";
  if (status >= 200) return "2xx";
  return "1xx";
}

interface FastifyLikeRequest {
  method: string; url: string; routeOptions?: { url?: string }; routerPath?: string;
  headers?: Record<string, unknown>;
  auth?: { tenantId?: string };
  tenant?: { tenantId?: string };
}
interface FastifyLikeReply { statusCode: number; header?(name: string, value: string): unknown }
interface FastifyLikeApp {
  addHook(name: string, fn: (req: FastifyLikeRequest, reply: FastifyLikeReply) => unknown): void;
  get(path: string, handler: (req: FastifyLikeRequest, reply: { type(c: string): unknown; send(payload?: unknown): unknown }) => unknown): void;
}

const __startTimes = new WeakMap<FastifyLikeRequest, bigint>();
const __requestIds = new WeakMap<FastifyLikeRequest, string>();

/**
 * D-5: x-request-id propagation.
 *
 * Spec contract: cross_cutting.observability.logging.required_fields
 * declares request_id as mandatory. The middleware reads the inbound
 * x-request-id header (Fastify lower-cases header names), mints a fresh
 * UUID when absent, and echoes the id on the response so callers can
 * correlate logs across services.
 */
export function readRequestId(req: FastifyLikeRequest): string {
  const cached = __requestIds.get(req);
  if (cached !== undefined) return cached;
  const headers = (req as { headers?: Record<string, unknown> }).headers || {};
  const raw = headers["x-request-id"] ?? headers["X-Request-Id"];
  const provided = typeof raw === "string" && raw.length > 0 && raw.length < 256 ? raw : null;
  const id = provided ?? (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2));
  __requestIds.set(req, id);
  return id;
}

function tenantIdFromRequest(req: FastifyLikeRequest): string {
  return req.tenant?.tenantId ?? req.auth?.tenantId ?? "none";
}

export function instrumentRequests(app: FastifyLikeApp): void {
  app.addHook("onRequest", async (req: FastifyLikeRequest) => {
    __startTimes.set(req, process.hrtime.bigint());
    // Establish the request id eagerly so handlers and downstream hooks
    // see the same value via readRequestId(req).
    readRequestId(req);
  });
  // Echo the request id on every response so clients (and the audit
  // harness) can correlate. preHandler runs after routing, where
  // reply.header is safe.
  app.addHook("preHandler", async (req: FastifyLikeRequest, reply: FastifyLikeReply) => {
    const id = readRequestId(req);
    (reply as unknown as { header(name: string, value: string): unknown }).header("x-request-id", id);
  });
  app.addHook("onResponse", async (req: FastifyLikeRequest, reply: FastifyLikeReply) => {
    const start = __startTimes.get(req);
    const route = (req.routeOptions && req.routeOptions.url) || req.routerPath || req.url || "unknown";
    const labels = {
      method: (req.method || "GET").toUpperCase(),
      route,
      status_class: statusClass(reply.statusCode || 0),
      tenant_id: tenantIdFromRequest(req),
    };
    metrics.requestsTotal.inc(labels);
    if (start !== undefined) {
      const ns = Number(process.hrtime.bigint() - start);
      metrics.requestDurationS.observe(ns / 1_000_000_000, labels);
    }
  });
}

/** Mount /metrics on the Fastify app. Returns the same content-type Prometheus expects. */
export function mountMetricsEndpoint(app: FastifyLikeApp, path = "/metrics"): void {
  app.get(path, async (_req: FastifyLikeRequest, reply: { type(c: string): unknown; send(payload?: unknown): unknown }) => {
    reply.type(METRICS_CONTENT_TYPE);
    return metricsText();
  });
}
