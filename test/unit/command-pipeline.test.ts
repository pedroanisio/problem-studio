// D2 regression tests (BEST_PRACTICES_ALIGNMENT.md): the auth → rate-limit →
// tenant → idempotency → validate → authorize pipeline used to be pasted into
// every command handler, so ordering fixes (CR9, CR29) had to be re-applied
// per handler. runCommandPipeline is now the single representation of that
// knowledge; these tests pin the behaviors the pasted copies each carried:
//   - CR9: rateLimit fires AFTER authenticate (bucket key needs req.auth).
//   - CR29: path params override body on shared keys; the strict variant
//     rejects a path/body id mismatch as validation_failed.
//   - Idempotent replay returns the stored outcome without running core.
//   - Validation runs BEFORE authorize (an unauthorized caller with a bad
//     body still gets 422 semantics, matching the pre-refactor handlers).
//   - G11: a core payload that violates the response schema is a loud 500.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { z } from "zod";

const calls = vi.hoisted(() => ({ order: [] as string[] }));

const idem = vi.hoisted(() => ({
  key: null as string | null,
  prev: null as { status: number; body: unknown; bodyHash?: string } | null,
  remembered: [] as unknown[],
}));

vi.mock("../../src/generated/middleware/auth.js", () => ({
  authenticate: vi.fn(async (req: { auth?: unknown }) => {
    calls.order.push("authenticate");
    req.auth = { subject: "test-subject" };
  }),
}));
vi.mock("../../src/generated/middleware/rateLimit.js", () => ({
  rateLimit: vi.fn(() => {
    calls.order.push("rateLimit");
  }),
}));
vi.mock("../../src/generated/middleware/rbac.js", () => ({
  authorize: vi.fn((_req: unknown, command: string) => {
    calls.order.push(`authorize:${command}`);
  }),
  // The pipeline authenticates with the op's registered schemes (F2): give the
  // mock a registry so scheme resolution has something real to consult.
  POLICIES: { TestCommand: { schemes: ["bearerAuth", "apiKeyAuth"], combinator: "one_of" } },
}));
vi.mock("../../src/generated/middleware/tenant.js", () => ({
  attachTenant: vi.fn((req: { tenant?: unknown }) => {
    calls.order.push("attachTenant");
    req.tenant = { tenantId: "t1", isAdmin: false };
  }),
  withRequestTenant: vi.fn(async (_req: unknown, fn: () => Promise<unknown>) => fn()),
}));
vi.mock("../../src/generated/middleware/idempotency.js", () => ({
  readKey: vi.fn(() => idem.key),
  principalScope: vi.fn(() => "scope-1"),
  hashBody: vi.fn(() => "hash-1"),
  previousOutcome: vi.fn(async () => idem.prev),
  failOnConflict: vi.fn((prev: { bodyHash?: string }, bodyHash: string, errorClass: string) => {
    if (prev.bodyHash !== undefined && prev.bodyHash !== bodyHash) {
      throw new Error(errorClass);
    }
  }),
  rememberOutcome: vi.fn(async (...args: unknown[]) => {
    idem.remembered.push(args);
  }),
}));

import { mergeCommandInput, runCommandPipeline } from "../../src/generated/middleware/commandPipeline.js";
import { DomainError } from "../../src/generated/errors.js";

const CommandSchema = z.object({ id: z.string(), payload: z.string() });
const ResponseSchema = z.object({ id: z.string(), done: z.boolean() });

function fakeReply() {
  const state: { status?: number } = {};
  return { state, reply: { code(s: number) { state.status = s; return this; } } as never };
}

function fakeReq(overrides: Record<string, unknown> = {}) {
  return { params: {}, body: { id: "b-1", payload: "x" }, ...overrides } as never;
}

const SPEC = {
  commandName: "TestCommand",
  commandSchema: CommandSchema,
  responseSchema: ResponseSchema,
  successStatus: 201,
  shapeErrorMessage: "TestCommand: handler return shape does not match declared successKind='entity'",
};

beforeEach(() => {
  calls.order.length = 0;
  idem.key = null;
  idem.prev = null;
  idem.remembered.length = 0;
});

describe("mergeCommandInput (CR29)", () => {
  it("gives path params precedence over body on shared keys", () => {
    const merged = mergeCommandInput({ id: "path-id" }, { id: "body-id", payload: "x" }, false);
    expect(merged).toEqual({ id: "path-id", payload: "x" });
  });

  it("tolerates absent params and body", () => {
    expect(mergeCommandInput(undefined, undefined, false)).toEqual({});
  });

  it("strict variant rejects a path/body id mismatch as validation_failed", () => {
    try {
      mergeCommandInput({ id: "a" }, { id: "b" }, true);
      expect.unreachable("expected a path-body-id-match rejection");
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).errorClass).toBe("validation_failed");
    }
  });

  it("strict variant accepts matching or absent ids", () => {
    expect(mergeCommandInput({ id: "a" }, { id: "a", payload: "x" }, true)).toEqual({ id: "a", payload: "x" });
    expect(mergeCommandInput({}, { id: "a", payload: "x" }, true)).toEqual({ id: "a", payload: "x" });
  });
});

describe("runCommandPipeline", () => {
  it("runs the CR9 order (authenticate before rateLimit) and validates before authorize", async () => {
    const { reply, state } = fakeReply();
    const result = await runCommandPipeline(fakeReq(), reply, SPEC, async (cmd: { id: string }) => ({ id: cmd.id, done: true }));
    expect(result).toEqual({ id: "b-1", done: true });
    expect(state.status).toBe(201);
    expect(calls.order).toEqual(["authenticate", "rateLimit", "attachTenant", "authorize:TestCommand"]);
  });

  it("replays a stored idempotent outcome without invoking core", async () => {
    idem.key = "idem-1";
    idem.prev = { status: 201, body: { id: "stored", done: true }, bodyHash: "hash-1" };
    const core = vi.fn();
    const { reply, state } = fakeReply();
    const result = await runCommandPipeline(fakeReq(), reply, SPEC, core);
    expect(result).toEqual({ id: "stored", done: true });
    expect(state.status).toBe(201);
    expect(core).not.toHaveBeenCalled();
    expect(idem.remembered).toHaveLength(0);
  });

  it("propagates an idempotency conflict for a different body under the same key", async () => {
    idem.key = "idem-1";
    idem.prev = { status: 201, body: {}, bodyHash: "different-hash" };
    const core = vi.fn();
    await expect(runCommandPipeline(fakeReq(), fakeReply().reply, SPEC, core)).rejects.toThrow("idempotency_conflict");
    expect(core).not.toHaveBeenCalled();
  });

  it("records the outcome under the idempotency key on success", async () => {
    idem.key = "idem-2";
    const { reply } = fakeReply();
    await runCommandPipeline(fakeReq(), reply, SPEC, async (cmd: { id: string }) => ({ id: cmd.id, done: true }));
    expect(idem.remembered).toHaveLength(1);
    const [tenantId, scope, key, , payload, status, bodyHash] = idem.remembered[0] as unknown[];
    expect(tenantId).toBe("t1");
    expect(scope).toBe("scope-1");
    expect(key).toBe("idem-2");
    expect(payload).toEqual({ id: "b-1", done: true });
    expect(status).toBe(201);
    expect(bodyHash).toBe("hash-1");
  });

  it("skips outcome recording without an idempotency key", async () => {
    await runCommandPipeline(fakeReq(), fakeReply().reply, SPEC, async (cmd: { id: string }) => ({ id: cmd.id, done: true }));
    expect(idem.remembered).toHaveLength(0);
  });

  it("rejects an invalid command as validation_failed without reaching authorize or core", async () => {
    const core = vi.fn();
    try {
      await runCommandPipeline(fakeReq({ body: { id: 42 } }), fakeReply().reply, SPEC, core);
      expect.unreachable("expected validation_failed");
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).errorClass).toBe("validation_failed");
    }
    expect(core).not.toHaveBeenCalled();
    expect(calls.order).not.toContain("authorize:TestCommand");
  });

  it("enforces the strict path/body id match when the spec demands it (CR29)", async () => {
    const core = vi.fn();
    const spec = { ...SPEC, pathBodyIdMustMatch: true };
    const req = fakeReq({ params: { id: "path-id" }, body: { id: "other-id", payload: "x" } });
    await expect(runCommandPipeline(req, fakeReply().reply, spec, core)).rejects.toBeInstanceOf(DomainError);
    expect(core).not.toHaveBeenCalled();
  });

  it("turns a response-shape violation into a loud internal_error (G11)", async () => {
    try {
      await runCommandPipeline(fakeReq(), fakeReply().reply, SPEC, async () => ({ wrong: true }));
      expect.unreachable("expected internal_error");
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).errorClass).toBe("internal_error");
      expect((err as DomainError).message).toContain("TestCommand: handler return shape does not match");
    }
  });
});
