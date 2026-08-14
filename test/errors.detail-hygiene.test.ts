import { describe, expect, it } from "vitest";
import { z } from "zod";

import { validationErrorFromZod } from "../src/application/errors/validation.js";
import { handleError } from "../src/generated/problem.js";

/**
 * Batch A2 — `detail` is prose for the human reviewer; `violations` is the
 * machine contract (frame-vocabulary §12: "never parses `detail` for control
 * flow"). Zod's `error.message` is a pretty-printed JSON array of the issues, so
 * passing it through made every validation envelope carry the machine payload
 * twice — once unreadable in `detail`, once structured in `violations` — on the
 * most frequent error class in the API.
 */

function fakeReply() {
  const state: { status?: number; headers: Record<string, string>; body?: any } = { headers: {} };
  const reply = {
    code(s: number) {
      state.status = s;
      return reply;
    },
    header(n: string, v: string) {
      state.headers[n.toLowerCase()] = v;
      return reply;
    },
    send(b: unknown) {
      state.body = b;
      return reply;
    },
  };
  return { reply: reply as any, state };
}

const schema = z.object({
  problemId: z.string().min(1),
  targetClauses: z.array(z.string().min(1)),
});

function zodError(input: unknown) {
  const parsed = schema.safeParse(input);
  if (parsed.success) throw new Error("fixture must fail validation");
  return parsed.error;
}

describe("A2 — validation `detail` is a sentence, not a JSON dump", () => {
  it("does not embed JSON structure or newlines in detail", () => {
    const error = validationErrorFromZod(zodError({ problemId: "", targetClauses: ["ok", ""] }));

    expect(error.message).not.toContain("{");
    expect(error.message).not.toContain("[");
    expect(error.message).not.toContain("\n");
    expect(error.message).not.toContain('"code"');
  });

  it("names the failing paths so the human reviewer can read the envelope", () => {
    const error = validationErrorFromZod(zodError({ problemId: "", targetClauses: ["ok", ""] }));

    expect(error.message).toContain("/problemId");
    expect(error.message).toContain("/targetClauses/1");
  });

  it("keeps the structured violations intact — the machine contract is unchanged", () => {
    const error = validationErrorFromZod(zodError({ problemId: "", targetClauses: ["ok", ""] }));

    expect(error.extra.violations).toEqual([
      { path: "/problemId", rule: "too_small", expected: expect.stringContaining("Too small") },
      { path: "/targetClauses/1", rule: "too_small", expected: expect.stringContaining("Too small") },
    ]);
  });

  it("stays compact as the issue count grows (detail is a summary, not a transcript)", () => {
    const wide = z.object(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, z.string()])));
    const parsed = wide.safeParse({});
    if (parsed.success) throw new Error("fixture must fail validation");

    const error = validationErrorFromZod(parsed.error);

    expect(error.message.length).toBeLessThan(parsed.error.message.length);
    expect(error.extra.violations).toHaveLength(12);
  });

  it("renders on the wire with a readable detail and the full violations array", () => {
    const { reply, state } = fakeReply();
    handleError({ id: "req-a2" } as any, reply, validationErrorFromZod(zodError({ problemId: "", targetClauses: [] })));

    expect(state.status).toBe(422);
    expect(state.body.code).toBe("ER:VAL");
    expect(state.body.detail).not.toContain("{");
    expect(Array.isArray(state.body.violations)).toBe(true);
  });

  it("leaves the no-ZodError fallback path unchanged", () => {
    const fallback = validationErrorFromZod(undefined, "payload missing");

    expect(fallback.message).toBe("payload missing");
    expect(fallback.extra.violations).toEqual([
      { path: "/", rule: "invalid_request", expected: "payload missing" },
    ]);
  });
});
