import { describe, expect, it } from "vitest";

import { DomainError, ExternalServiceError } from "../src/generated/errors.js";
import { handleError } from "../src/generated/problem.js";
import { loadProblemGraph, deleteProblemGraph, sparqlQuery } from "../src/infrastructure/triplestore.js";
import { fetchArxiv, fetchPubmed } from "../src/infrastructure/bibliographic-fetch.js";
import { extractCanonicalTriples } from "../src/infrastructure/canonical-extractor.js";

/**
 * Batch A1 — an upstream failure must reach the agent as ER:EXT (502, retryable,
 * backoff_retry), never as ER:INT (500, not retryable, escalate).
 *
 * Two independent defects are pinned here, because they have different site
 * lists and one can be fixed without the other:
 *
 *   CLASSIFICATION  raw `throw new Error(...)` in src/infrastructure/** reaches
 *                   handleError's terminal branch and is reported as an internal
 *                   server fault. An agent is told to escalate to a human when
 *                   the correct move is bounded backoff.
 *
 *   LEAK            the upstream response BODY is interpolated into the thrown
 *                   message and therefore into the envelope's `detail`. This is
 *                   true even on the canonical-extractor path, which classifies
 *                   correctly but still forwards the body verbatim.
 */

const UPSTREAM_BODY = "UPSTREAM-BODY-a3f9-must-not-leak";

function fakeReply() {
  const state: { status?: number; headers: Record<string, string>; body?: any } = { headers: {} };
  const reply = {
    code(status: number) {
      state.status = status;
      return reply;
    },
    header(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return reply;
    },
    send(body: unknown) {
      state.body = body;
      return reply;
    },
  };
  return { reply: reply as any, state };
}

function envelopeFor(err: unknown) {
  const { reply, state } = fakeReply();
  handleError({ id: "req-ext" } as any, reply, err);
  return state;
}

/** A fetch that fails with `status` and a body that must never reach the client. */
function failingFetch(status = 500) {
  return (async () =>
    ({
      ok: false,
      status,
      text: async () => UPSTREAM_BODY,
      json: async () => ({ error: UPSTREAM_BODY }),
    }) as unknown as Response) as unknown as typeof fetch;
}

const FUSEKI = { url: "http://fuseki.test:3030", dataset: "frame", user: "admin", password: "pw" };
const BIB = { arxivUrl: "http://arxiv.test/query", pubmedUrl: "http://pubmed.test/esummary" };

describe("A1 — external failures are classified as ER:EXT, not ER:INT", () => {
  it("maps ExternalServiceError to the retryable 502 backoff contract", () => {
    const state = envelopeFor(new ExternalServiceError("fuseki", "graph load failed", 503));

    expect(state.status).toBe(502);
    expect(state.body.code).toBe("ER:EXT");
    expect(state.body.title).toBe("external_service_failed");
    expect(state.body.retryable).toBe(true);
    expect(state.body.remediation).toEqual({ action: "backoff_retry" });
  });

  it("names the failing service and upstream status so an agent can log and back off", () => {
    const state = envelopeFor(new ExternalServiceError("fuseki", "graph load failed", 503));

    expect(state.body.detail).toContain("fuseki");
    expect(state.body.detail).toContain("503");
  });

  it("still reports a genuine internal fault as ER:INT (no over-broad reclassification)", () => {
    const state = envelopeFor(new Error("null pointer in the verdict recompute"));

    expect(state.status).toBe(500);
    expect(state.body.code).toBe("ER:INT");
    expect(state.body.retryable).toBe(false);
    expect(state.body.remediation).toEqual({ action: "escalate" });
  });

  it("leaves DomainError classification untouched", () => {
    const state = envelopeFor(new DomainError("not_found", "Problem not found"));

    expect(state.status).toBe(404);
    expect(state.body.code).toBe("ER:NFD");
  });

  it("omits the upstream status when there is none (circuit open, no call made)", () => {
    const state = envelopeFor(new ExternalServiceError("canonical_extractor", "circuit open"));

    expect(state.status).toBe(502);
    expect(state.body.detail).toBe("canonical_extractor: circuit open");
    expect(state.body.detail).not.toContain("undefined");
  });

  it("keeps the upstream body off the envelope but on the instance for logs", () => {
    const err = new ExternalServiceError("fuseki", "query failed", 500, UPSTREAM_BODY);

    expect(err.upstreamBody).toBe(UPSTREAM_BODY);
    expect(envelopeFor(err).body.detail).not.toContain(UPSTREAM_BODY);
  });

  it("still reports a non-Error thrown value as ER:INT", () => {
    const state = envelopeFor("a bare string was thrown");

    expect(state.status).toBe(500);
    expect(state.body.code).toBe("ER:INT");
  });
});

describe("A1 — triple store failures", () => {
  it("loadProblemGraph raises ExternalServiceError without the upstream body", async () => {
    await expect(
      loadProblemGraph("t1", "p1", "<a> <b> <c> .", FUSEKI, failingFetch(500)),
    ).rejects.toBeInstanceOf(ExternalServiceError);

    const err = await loadProblemGraph("t1", "p1", "x", FUSEKI, failingFetch(500)).catch((e) => e);
    expect(err.service).toBe("fuseki");
    expect(err.upstreamStatus).toBe(500);
    expect(err.message).not.toContain(UPSTREAM_BODY);
    expect(envelopeFor(err).body.detail).not.toContain(UPSTREAM_BODY);
  });

  it("deleteProblemGraph raises ExternalServiceError without the upstream body", async () => {
    const err = await deleteProblemGraph("t1", "p1", FUSEKI, failingFetch(502)).catch((e) => e);

    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.message).not.toContain(UPSTREAM_BODY);
    expect(envelopeFor(err).status).toBe(502);
  });

  it("sparqlQuery raises ExternalServiceError without the upstream body", async () => {
    const err = await sparqlQuery("SELECT * WHERE { ?s ?p ?o }", FUSEKI, failingFetch(500)).catch((e) => e);

    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.message).not.toContain(UPSTREAM_BODY);
  });
});

describe("A1 — bibliographic source failures", () => {
  it("arxiv fetch failure is external, not internal", async () => {
    const err = await fetchArxiv("q", 10, BIB, failingFetch(503)).catch((e) => e);

    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.service).toBe("arxiv");
    expect(envelopeFor(err).body.code).toBe("ER:EXT");
  });

  it("pubmed fetch failure is external, not internal", async () => {
    const err = await fetchPubmed(["1"], BIB, failingFetch(429)).catch((e) => e);

    expect(err).toBeInstanceOf(ExternalServiceError);
    expect(err.service).toBe("pubmed");
    expect(envelopeFor(err).body.code).toBe("ER:EXT");
  });
});

describe("A1 — the canonical extractor classifies correctly but must stop leaking", () => {
  it("does not forward the upstream response body into the surfaced message", async () => {
    const err = await extractCanonicalTriples(
      "a statement",
      { url: "http://extractor.test" },
      failingFetch(500),
      {},
    ).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.message).not.toContain(UPSTREAM_BODY);
    expect(err.message).toContain("500");
  });

  it("rejects oversized input as a client validation failure, not a server fault", async () => {
    const err = await extractCanonicalTriples(
      "x".repeat(50),
      { url: "http://extractor.test" },
      failingFetch(200),
      { maxStatementChars: 10 },
    ).catch((e) => e);

    const state = envelopeFor(err);
    expect(state.status).toBe(422);
    expect(state.body.code).toBe("ER:VAL");
  });
});
