import { describe, expect, it } from "vitest";
import { ERROR_REGISTRY, DomainError } from "../src/generated/errors.js";
import { handleError } from "../src/generated/problem.js";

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

describe("ADR-0001 error envelope", () => {
  it("serializes every registry class with code, status, retryable, law, and remediation", () => {
    for (const [errorClass, row] of Object.entries(ERROR_REGISTRY)) {
      const { reply, state } = fakeReply();
      handleError({ id: "req-test" } as any, reply, new DomainError(errorClass as any, "detail"));

      expect(state.status, errorClass).toBe(row.status);
      expect(state.headers["content-type"], errorClass).toBe("application/problem+json");
      expect(state.body, errorClass).toMatchObject({
        type: `https://errors.example/${errorClass}`,
        title: errorClass,
        status: row.status,
        detail: "detail",
        instance: "req-test",
        code: row.code,
        retryable: row.retryable,
        law: row.law,
        remediation: { action: row.remediation },
      });
    }
  });

  it("serializes default remediations with the fields required by the ADR discriminants", () => {
    const expected: Record<string, Record<string, unknown>> = {
      reference_not_found: { action: "create_referent", resource: "unknown", businessKey: "unknown", then: "retry" },
      duplicate_resource: { action: "use_existing", id: "unknown" },
      invalid_state_transition: { action: "legal_transition", allowed: [] },
      rate_limited: { action: "wait_retry", retryAfter: 0 },
    };

    for (const [errorClass, remediation] of Object.entries(expected)) {
      const { reply, state } = fakeReply();
      handleError({ id: "req-remediation" } as any, reply, new DomainError(errorClass as any, "detail"));

      expect(state.body.remediation, errorClass).toEqual(remediation);
      if (errorClass === "rate_limited") expect(state.body.retryAfter).toBe(0);
    }
  });

  it("carries structured violations and remediation supplied by DomainError extras", () => {
    const { reply, state } = fakeReply();
    handleError(
      { id: "req-ref" } as any,
      reply,
      new DomainError("reference_not_found", "claimId 'missing' does not resolve to claims", {
        violations: [
          {
            path: "/claimId",
            value: "missing",
            rule: "reference-exists",
            expected: "claims",
            policy: "STRICT",
          },
        ],
        remediation: { action: "create_referent", resource: "claims", businessKey: "missing", then: "retry" },
      }),
    );

    expect(state.status).toBe(422);
    expect(state.body).toMatchObject({
      code: "ER:REF",
      retryable: false,
      law: "reference-policy:STRICT",
      violations: [{ path: "/claimId", value: "missing", expected: "claims", policy: "STRICT" }],
      remediation: { action: "create_referent", resource: "claims", businessKey: "missing", then: "retry" },
    });
  });

  it("keeps Fastify transport 4xx errors outside the ER taxonomy", () => {
    const { reply, state } = fakeReply();
    const err = Object.assign(new Error("Unsupported Media Type"), {
      statusCode: 415,
      code: "FST_ERR_CTP_INVALID_MEDIA_TYPE",
    });

    handleError({ id: "req-transport" } as any, reply, err);

    expect(state.status).toBe(415);
    expect(state.body.title).toBe("FST_ERR_CTP_INVALID_MEDIA_TYPE");
    expect(state.body).not.toHaveProperty("code");
  });

  it("serializes unexpected server errors as ER:INT envelopes", () => {
    const { reply, state } = fakeReply();

    handleError({ id: "req-bare" } as any, reply, new Error("boom"));

    expect(state.status).toBe(500);
    expect(state.body).toMatchObject({
      type: "https://errors.example/internal_error",
      title: "internal_error",
      status: 500,
      detail: "boom",
      instance: "req-bare",
      code: "ER:INT",
      retryable: false,
      remediation: { action: "escalate" },
    });
  });
});
