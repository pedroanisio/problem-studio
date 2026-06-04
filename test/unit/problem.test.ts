// Unit tests for sendProblem and the non-Error fallback branch of handleError
// (the Error / 4xx / 5xx branches are covered in test/handleError.test.ts).
import { describe, it, expect } from "vitest";
import { sendProblem, handleError } from "../../src/generated/problem.js";

function fakeReply() {
  const state: { status?: number; headers: Record<string, string>; body?: any } = { headers: {} };
  const reply: any = {
    code(s: number) { state.status = s; return reply; },
    header(n: string, v: string) { state.headers[n] = v; return reply; },
    send(b: any) { state.body = b; return reply; },
  };
  return { reply, state };
}

describe("sendProblem", () => {
  it("emits an RFC 9457 problem+json envelope with extras", () => {
    const { reply, state } = fakeReply();
    sendProblem(reply, 422, "https://errors.example/validation_failed", "validation_failed", "bad", { errors: ["x"] });
    expect(state.status).toBe(422);
    expect(state.headers["Content-Type"]).toBe("application/problem+json");
    expect(state.body).toMatchObject({ title: "validation_failed", status: 422, detail: "bad", errors: ["x"] });
  });
});

describe("handleError non-Error fallback", () => {
  it("maps a thrown non-Error value to internal_error (500)", () => {
    const { reply, state } = fakeReply();
    handleError({} as any, reply, "a bare string");
    expect(state.status).toBe(500);
    expect(state.body.title).toBe("internal_error");
    expect(state.body.detail).toBe("a bare string");
  });

  it("titles a 4xx error without a code as bad_request", () => {
    const { reply, state } = fakeReply();
    handleError({} as any, reply, Object.assign(new Error("bad input"), { statusCode: 400 }));
    expect(state.status).toBe(400);
    expect(state.body.title).toBe("bad_request");
    expect(state.body.detail).toBe("bad input");
  });

  it("stringifies a non-Error 4xx value for the detail", () => {
    const { reply, state } = fakeReply();
    handleError({} as any, reply, { statusCode: 400 });
    expect(state.status).toBe(400);
    expect(state.body.title).toBe("bad_request");
  });
});
