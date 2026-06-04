// Unit test for handleError's status mapping. Verifies that framework/client
// errors carrying a 4xx statusCode (e.g. Fastify content-type errors) are
// surfaced with that status — not masked as 500 — while genuine unexpected
// errors still map to 500.
import { describe, it, expect } from "vitest";
import { handleError } from "../src/generated/problem.js";
import { DomainError } from "../src/generated/errors.js";

function fakeReply() {
  const state: { status?: number; body?: unknown } = {};
  const reply = {
    code(s: number) { state.status = s; return reply; },
    header() { return reply; },
    send(b: unknown) { state.body = b; return reply; },
  };
  return { reply: reply as any, state };
}

describe("handleError status mapping", () => {
  it("maps a DomainError to its taxonomy status", () => {
    const { reply, state } = fakeReply();
    handleError({} as any, reply, new DomainError("not_found", "missing"));
    expect(state.status).toBe(404);
    expect((state.body as any).title).toBe("not_found");
  });

  it("honors a 4xx statusCode on a framework error (415, not 500)", () => {
    const { reply, state } = fakeReply();
    const err = Object.assign(new Error("Unsupported Media Type"), {
      statusCode: 415,
      code: "FST_ERR_CTP_INVALID_MEDIA_TYPE",
    });
    handleError({} as any, reply, err);
    expect(state.status).toBe(415);
    expect((state.body as any).title).toBe("FST_ERR_CTP_INVALID_MEDIA_TYPE");
  });

  it("maps an unexpected error (no statusCode) to 500", () => {
    const { reply, state } = fakeReply();
    handleError({} as any, reply, new Error("boom"));
    expect(state.status).toBe(500);
    expect((state.body as any).title).toBe("internal_error");
  });

  it("does not treat a 5xx statusCode as a client error", () => {
    const { reply, state } = fakeReply();
    const err = Object.assign(new Error("upstream"), { statusCode: 503 });
    handleError({} as any, reply, err);
    expect(state.status).toBe(500);
  });
});
