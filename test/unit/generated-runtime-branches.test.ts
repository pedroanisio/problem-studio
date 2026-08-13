import { afterEach, describe, expect, it, vi } from "vitest";

const state = {
  pending: [] as Array<Record<string, any>>,
  subs: [] as Array<Record<string, any>>,
  inserts: [] as Array<Record<string, any>>,
  updates: [] as Array<Record<string, any>>,
};

function mockGeneratedDb() {
  let selectCall = 0;
  const db = {
    select: vi.fn(() => {
      const call = selectCall++;
      return {
        from: vi.fn(() => ({
          where: vi.fn(() =>
            call === 0
              ? { limit: vi.fn(async (limit: number) => state.pending.slice(0, limit)) }
              : Promise.resolve(state.subs),
          ),
        })),
      };
    }),
    insert: vi.fn(() => ({
      values: vi.fn(async (row: Record<string, any>) => {
        state.inserts.push(row);
      }),
    })),
    update: vi.fn(() => ({
      set: vi.fn((patch: Record<string, any>) => ({
        where: vi.fn(async () => {
          state.updates.push(patch);
        }),
      })),
    })),
  };
  vi.doMock("../../src/generated/db.js", () => ({ db }));
  return db;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
  state.pending = [];
  state.subs = [];
  state.inserts = [];
  state.updates = [];
});

describe("generated webhook runtime branches", () => {
  it("publishes events with no matching subscriptions", async () => {
    mockGeneratedDb();
    state.pending = [{ id: "event-empty", eventName: "ProblemCreated", tenantId: "t1", payload: {}, attempts: 0, maxAttempts: 3 }];
    state.subs = [{ id: "sub-other", name: "Other", events: ["ClaimCreated"], active: true, url: "http://hook", secret: "s", signatureScheme: "hmac_sha256" }];
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { dispatchPendingEvents } = await import("../../src/generated/webhooks/worker.js");
    await expect(dispatchPendingEvents(10)).resolves.toEqual({ processed: 1, published: 1, retried: 0, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.updates.at(-1)).toMatchObject({ status: "published", attempts: 1, lastError: null });
  });

  it("records delivered, retry, and failed webhook attempts", async () => {
    mockGeneratedDb();
    state.pending = [
      { id: "event-ok", eventName: "ProblemCreated", tenantId: "t1", payload: { ok: true }, attempts: 0, maxAttempts: 3 },
      { id: "event-retry", eventName: "ClaimCreated", tenantId: "t1", payload: {}, attempts: 0, maxAttempts: 3 },
      { id: "event-fail", eventName: "FactCreated", tenantId: "t1", payload: {}, attempts: 2, maxAttempts: 3 },
    ];
    state.subs = [
      { id: "sub-ok", name: "Ok", events: ["ProblemCreated"], active: true, url: "http://ok", secret: "s", signatureScheme: "hmac_sha256" },
      { id: "sub-retry", name: "Retry", events: ["ClaimCreated"], active: true, url: "http://retry", secret: "s", signatureScheme: "hmac_sha256" },
      { id: "sub-fail", name: "Fail", events: ["FactCreated"], active: true, url: "http://fail", secret: "s", signatureScheme: "hmac_sha512" },
    ];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({ ok: true, status: 202 })
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockRejectedValueOnce(new Error("network down")),
    );

    const { dispatchPendingEvents } = await import("../../src/generated/webhooks/worker.js");
    await expect(dispatchPendingEvents()).resolves.toEqual({ processed: 3, published: 1, retried: 1, failed: 1 });
    expect(state.inserts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventId: "event-ok", subscriptionId: "sub-ok", status: "delivered", statusCode: 202, lastError: null }),
        expect.objectContaining({ eventId: "event-retry", subscriptionId: "sub-retry", status: "failed", statusCode: 500, lastError: "HTTP 500" }),
        expect.objectContaining({ eventId: "event-fail", subscriptionId: "sub-fail", status: "failed", statusCode: null, lastError: "network down" }),
      ]),
    );
    expect(state.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: "published", attempts: 1, lastError: null }),
        expect.objectContaining({ attempts: 1, lastError: "HTTP 500 from subscription 'Retry'" }),
        expect.objectContaining({ status: "failed", attempts: 3, lastError: "network down" }),
      ]),
    );
  });

  it("starts the polling worker idempotently and stops it", async () => {
    mockGeneratedDb();
    vi.useFakeTimers();
    try {
      const { startWebhookWorker, stopWebhookWorker } = await import("../../src/generated/webhooks/worker.js");
      await startWebhookWorker(1000);
      await startWebhookWorker(1000);
      expect(vi.getTimerCount()).toBe(1);
      stopWebhookWorker();
      expect(vi.getTimerCount()).toBe(0);
      stopWebhookWorker();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("generated query handler input branches", () => {
  it("defaults missing params/query objects before schema parsing", async () => {
    vi.doMock("../../src/generated/middleware/auth.js", () => ({
      APPLICATION_AUTH_SCHEMES: ["bearerAuth", "apiKeyAuth"],
      authenticate: vi.fn(async (request: any) => {
        request.auth = { subject: "u1", roles: ["researcher"], scopes: [] };
      }),
    }));
    vi.doMock("../../src/generated/middleware/rateLimit.js", () => ({ rateLimit: vi.fn() }));
    vi.doMock("../../src/generated/middleware/tenant.js", () => ({
      attachTenant: vi.fn((request: any) => {
        request.tenant = { tenantId: "t1", role: "researcher", isAdmin: false };
      }),
      withRequestTenant: vi.fn(async (_request: any, fn: () => Promise<unknown>) => fn()),
    }));
    vi.doMock("../../src/generated/middleware/rbac.js", () => ({ authorize: vi.fn() }));
    vi.doMock("../../src/generated/types.js", () => ({
      ListClaimsForProblemQuerySchema: {
        safeParse: vi.fn((input) => ({ success: true, data: { problemId: input.problemId ?? "fallback", limit: input.limit } })),
      },
      ListFactsForProblemQuerySchema: {
        safeParse: vi.fn((input) => ({ success: true, data: { problemId: input.problemId ?? "fallback", limit: input.limit } })),
      },
      ListSourcesForProblemQuerySchema: {
        safeParse: vi.fn((input) => ({ success: true, data: { problemId: input.problemId ?? "fallback", limit: input.limit } })),
      },
      ListStudiosForProblemQuerySchema: {
        safeParse: vi.fn((input) => ({ success: true, data: { problemId: input.problemId ?? "fallback", limit: input.limit } })),
      },
      GetSourceQuerySchema: {
        safeParse: vi.fn((input) => ({ success: true, data: { id: input.id ?? "source-1" } })),
      },
    }));
    vi.doMock("../../src/generated/repos/index.js", () => ({
      listClaimsByProblem: vi.fn(async (_problemId: string, limit: number) => [{ id: "claim-1", limit }]),
      listFactsByProblem: vi.fn(async (_problemId: string, limit: number) => [{ id: "fact-1", limit }]),
      listSourcesByProblem: vi.fn(async (_problemId: string, limit: number) => [{ id: "source-list-1", limit }]),
      listStudiosByProblem: vi.fn(async (_problemId: string, limit: number) => [{ id: "studio-1", limit }]),
      getSourceById: vi.fn(async (id: string) => ({ id, createdAt: new Date("2026-01-01T00:00:00Z") })),
      serializeRow: vi.fn((row: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])),
      ),
    }));

    const list = await import("../../src/generated/handlers/queries/ListClaimsForProblem.js");
    const facts = await import("../../src/generated/handlers/queries/ListFactsForProblem.js");
    const sources = await import("../../src/generated/handlers/queries/ListSourcesForProblem.js");
    const studios = await import("../../src/generated/handlers/queries/ListStudiosForProblem.js");
    const get = await import("../../src/generated/handlers/queries/GetSource.js");
    await expect(list.handleListClaimsForProblem({} as any, {} as any)).resolves.toEqual({
      items: [{ id: "claim-1", limit: 200 }],
      nextCursor: null,
    });
    await expect(facts.handleListFactsForProblem({} as any, {} as any)).resolves.toEqual({
      items: [{ id: "fact-1", limit: 200 }],
      nextCursor: null,
    });
    await expect(sources.handleListSourcesForProblem({} as any, {} as any)).resolves.toEqual({
      items: [{ id: "source-list-1", limit: 200 }],
      nextCursor: null,
    });
    await expect(studios.handleListStudiosForProblem({} as any, {} as any)).resolves.toEqual({
      items: [{ id: "studio-1", limit: 100 }],
      nextCursor: null,
    });
    await expect(get.handleGetSource({} as any, {} as any)).resolves.toMatchObject({
      id: "source-1",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("falls back to a generic validation message when schema failures omit an error", async () => {
    vi.doMock("../../src/generated/middleware/auth.js", () => ({
      APPLICATION_AUTH_SCHEMES: ["bearerAuth", "apiKeyAuth"],
      authenticate: vi.fn(async (request: any) => {
        request.auth = { subject: "u1", roles: ["researcher"], scopes: [] };
      }),
    }));
    vi.doMock("../../src/generated/middleware/rateLimit.js", () => ({ rateLimit: vi.fn() }));
    vi.doMock("../../src/generated/middleware/tenant.js", () => ({
      attachTenant: vi.fn((request: any) => {
        request.tenant = { tenantId: "t1", role: "researcher", isAdmin: false };
      }),
      withRequestTenant: vi.fn(async (_request: any, fn: () => Promise<unknown>) => fn()),
    }));
    vi.doMock("../../src/generated/middleware/rbac.js", () => ({ authorize: vi.fn() }));
    const failedParse = vi.fn(() => ({ success: false }));
    vi.doMock("../../src/generated/types.js", () => ({
      ListClaimsForProblemQuerySchema: { safeParse: failedParse },
      ListFactsForProblemQuerySchema: { safeParse: failedParse },
      ListSourcesForProblemQuerySchema: { safeParse: failedParse },
      ListStudiosForProblemQuerySchema: { safeParse: failedParse },
      GetSourceQuerySchema: { safeParse: failedParse },
    }));
    vi.doMock("../../src/generated/repos/index.js", () => ({
      listClaimsByProblem: vi.fn(),
      listFactsByProblem: vi.fn(),
      listSourcesByProblem: vi.fn(),
      listStudiosByProblem: vi.fn(),
      getSourceById: vi.fn(),
      serializeRow: vi.fn(),
    }));

    const list = await import("../../src/generated/handlers/queries/ListClaimsForProblem.js");
    const facts = await import("../../src/generated/handlers/queries/ListFactsForProblem.js");
    const sources = await import("../../src/generated/handlers/queries/ListSourcesForProblem.js");
    const studios = await import("../../src/generated/handlers/queries/ListStudiosForProblem.js");
    const get = await import("../../src/generated/handlers/queries/GetSource.js");
    const expectGenericValidation = async (promise: Promise<unknown>) => {
      await expect(promise).rejects.toMatchObject({ errorClass: "validation_failed", message: "invalid request" });
    };

    await expectGenericValidation(list.handleListClaimsForProblem({} as any, {} as any));
    await expectGenericValidation(facts.handleListFactsForProblem({} as any, {} as any));
    await expectGenericValidation(sources.handleListSourcesForProblem({} as any, {} as any));
    await expectGenericValidation(studios.handleListStudiosForProblem({} as any, {} as any));
    await expectGenericValidation(get.handleGetSource({} as any, {} as any));
  });
});
