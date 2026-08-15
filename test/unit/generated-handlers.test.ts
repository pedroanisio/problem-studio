import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  commandOk: true,
  queryOk: true,
  responseOk: true,
  previousOutcome: null as null | { status: number; body: unknown },
  problemTenantId: "t1",
  studioTenantId: "t1",
  question: { id: "q1", tenantId: "t1", problemId: "p1", question: "Q?", status: "open", version: 1 },
  updatedQuestion: { id: "q1", tenantId: "t1", problemId: "p1", question: "Q?", status: "resolved", version: 2 },
  source: { id: "s1", tenantId: "t1", problemId: "p1", kind: "paper", citation: "C" },
};

const rememberOutcome = vi.fn();
const failOnConflict = vi.fn();
const insertQuestion = vi.fn();
const insertSession = vi.fn();
const insertStudio = vi.fn();
const insertSource = vi.fn();
const enqueueEvent = vi.fn();

function req(overrides: Record<string, unknown> = {}): any {
  return {
    headers: {},
    body: { problemId: "p1", question: "Q?", priority: "high" },
    params: {},
    query: {},
    ...overrides,
  };
}

function reply(): any {
  return {
    status: undefined as number | undefined,
    // A real FastifyReply always carries header(); the double must too, or a
    // handler that sets one (e.g. the ETag ResolveQuestion emits) fails here
    // for a reason that has nothing to do with the behavior under test.
    headers: {} as Record<string, unknown>,
    code(value: number) {
      this.status = value;
      return this;
    },
    header(name: string, value: unknown) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
  };
}

async function loadHandlers() {
  vi.resetModules();
  state.commandOk = true;
  state.queryOk = true;
  state.responseOk = true;
  state.previousOutcome = null;
  state.problemTenantId = "t1";
  state.studioTenantId = "t1";
  state.question = { id: "q1", tenantId: "t1", problemId: "p1", question: "Q?", status: "open", version: 1 };
  state.updatedQuestion = { id: "q1", tenantId: "t1", problemId: "p1", question: "Q?", status: "resolved", version: 2 };
  state.source = { id: "s1", tenantId: "t1", problemId: "p1", kind: "paper", citation: "C" };
  rememberOutcome.mockReset();
  failOnConflict.mockReset();
  insertQuestion.mockReset();
  insertSession.mockReset();
  insertStudio.mockReset();
  insertSource.mockReset();
  enqueueEvent.mockReset();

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
  vi.doMock("../../src/generated/middleware/rbac.js", () => ({ authorize: vi.fn(), POLICIES: {} }));
  vi.doMock("../../src/generated/config.js", () => ({ RUNTIME_CONFIG: { idempotencyTtlS: 30 } }));
  vi.doMock("../../src/generated/outbox.js", () => ({ enqueueEvent }));
  vi.doMock("../../src/generated/middleware/idempotency.js", () => ({
    readKey: vi.fn((request: any) => request.headers?.["idempotency-key"] ?? ""),
    principalScope: vi.fn(() => "scope:u1"),
    hashBody: vi.fn(() => "body-hash"),
    previousOutcome: vi.fn(async () => state.previousOutcome),
    failOnConflict,
    rememberOutcome,
  }));
  vi.doMock("../../src/generated/types.js", () => {
    const commandSchema = {
      safeParse: vi.fn(() =>
        state.commandOk
          ? { success: true, data: { problemId: "p1", question: "Q?", priority: "high", studioId: "studio-1", sessionFile: "run.json", kind: "paper", citation: "C", reliability: "authoritative", id: "q1", questionId: "q1" } }
          : { success: false, error: undefined },
      ),
    };
    const querySchema = {
      safeParse: vi.fn(() => (state.queryOk ? { success: true, data: { id: "s1", problemId: "p1" } } : { success: false, error: undefined })),
    };
    const responseSchema = {
      safeParse: vi.fn(() =>
        state.responseOk ? { success: true, data: {} } : { success: false, error: { message: "bad response" } },
      ),
    };
    return {
      AskQuestionCommandSchema: commandSchema,
      AskQuestionResponseSchema: responseSchema,
      CommitSessionCommandSchema: commandSchema,
      CommitSessionResponseSchema: responseSchema,
      CreateStudioCommandSchema: commandSchema,
      CreateStudioResponseSchema: responseSchema,
      CreateSourceCommandSchema: commandSchema,
      CreateSourceResponseSchema: responseSchema,
      ResolveQuestionCommandSchema: commandSchema,
      ResolveQuestionResponseSchema: responseSchema,
      GetSourceQuerySchema: querySchema,
      ListClaimsForProblemQuerySchema: querySchema,
      ListFactsForProblemQuerySchema: querySchema,
      ListSourcesForProblemQuerySchema: querySchema,
      ListStudiosForProblemQuerySchema: querySchema,
    };
  });
  vi.doMock("../../src/generated/repos/index.js", () => ({
    insertQuestion,
    insertSession,
    insertStudio,
    insertSource,
    getProblemById: vi.fn(async (id: string) => ({ id, tenantId: state.problemTenantId, title: "Problem", createdAt: new Date("2026-01-01T00:00:00Z") })),
    getStudioById: vi.fn(async (id: string) => ({ id, tenantId: state.studioTenantId, name: "Studio", createdAt: new Date("2026-01-01T00:00:00Z") })),
    getQuestionById: vi.fn(async () => state.question),
    updateQuestion: vi.fn(async () => state.updatedQuestion),
    getSourceById: vi.fn(async () => state.source),
    listClaimsByProblem: vi.fn(async () => [{ id: "claim-1", createdAt: new Date("2026-01-01T00:00:00Z") }]),
    listFactsByProblem: vi.fn(async () => [{ id: "fact-1", createdAt: new Date("2026-01-01T00:00:00Z") }]),
    listSourcesByProblem: vi.fn(async () => [{ id: "source-1", tenantId: "t1", createdAt: new Date("2026-01-01T00:00:00Z") }]),
    listStudiosByProblem: vi.fn(async () => [{ id: "studio-1", tenantId: "t1", createdAt: new Date("2026-01-01T00:00:00Z") }]),
    serializeRow: vi.fn((row: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])),
    ),
  }));

  const ask = await import("../../src/generated/handlers/commands/AskQuestion.js");
  const commit = await import("../../src/generated/handlers/commands/CommitSession.js");
  const studio = await import("../../src/generated/handlers/commands/CreateStudio.js");
  const source = await import("../../src/generated/handlers/commands/CreateSource.js");
  const resolve = await import("../../src/generated/handlers/commands/ResolveQuestion.js");
  const getSource = await import("../../src/generated/handlers/queries/GetSource.js");
  const listClaims = await import("../../src/generated/handlers/queries/ListClaimsForProblem.js");
  const listFacts = await import("../../src/generated/handlers/queries/ListFactsForProblem.js");
  const listSources = await import("../../src/generated/handlers/queries/ListSourcesForProblem.js");
  const listStudios = await import("../../src/generated/handlers/queries/ListStudiosForProblem.js");
  return { ask, commit, studio, source, resolve, getSource, listClaims, listFacts, listSources, listStudios };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("generated handler branch behavior", () => {
  it("replays idempotent command outcomes before parsing", async () => {
    const handlers = await loadHandlers();
    state.previousOutcome = { status: 202, body: { cached: true } };
    const res = reply();
    await expect(handlers.ask.handleAskQuestion(req({ headers: { "idempotency-key": "k" } }), res)).resolves.toEqual({ cached: true });
    expect(res.status).toBe(202);
    expect(failOnConflict).toHaveBeenCalledWith(state.previousOutcome, "body-hash", "idempotency_conflict");
  });

  it("remembers fresh idempotent command outcomes", async () => {
    const handlers = await loadHandlers();
    const res = reply();
    const output = await handlers.source.handleCreateSource(req({ headers: { "idempotency-key": "k" } }), res);
    expect(res.status).toBe(201);
    expect(output).toMatchObject({ problemId: "p1", citation: "C" });
    expect(insertSource).toHaveBeenCalledTimes(1);
    expect(rememberOutcome).toHaveBeenCalledWith("t1", "scope:u1", "k", 30, expect.any(Object), 201, "body-hash");
  });

  it("rejects invalid command and invalid response shapes", async () => {
    const handlers = await loadHandlers();
    state.commandOk = false;
    await expect(handlers.studio.handleCreateStudio(req(), reply())).rejects.toMatchObject({
      errorClass: "validation_failed",
      message: "invalid request",
    });

    state.commandOk = true;
    state.responseOk = false;
    await expect(handlers.studio.handleCreateStudio(req(), reply())).rejects.toMatchObject({
      errorClass: "internal_error",
    });
  });

  it("rejects additional command response-shape drift paths", async () => {
    const handlers = await loadHandlers();
    state.responseOk = false;

    await expect(handlers.ask.handleAskQuestion(req(), reply())).rejects.toMatchObject({
      errorClass: "internal_error",
    });
    await expect(handlers.source.handleCreateSource(req(), reply())).rejects.toMatchObject({
      errorClass: "internal_error",
    });
    await expect(handlers.commit.handleCommitSession(req({ body: { studioId: "studio-1", sessionFile: "run.json" } }), reply()))
      .rejects.toMatchObject({
        errorClass: "internal_error",
      });
  });

  it("rejects kept-alongside command writes against another tenant's owner row", async () => {
    const handlers = await loadHandlers();
    state.problemTenantId = "other-tenant";
    await expect(handlers.ask.handleAskQuestion(req(), reply())).rejects.toMatchObject({ errorClass: "forbidden" });
    await expect(handlers.studio.handleCreateStudio(req(), reply())).rejects.toMatchObject({ errorClass: "forbidden" });
    await expect(handlers.source.handleCreateSource(req(), reply())).rejects.toMatchObject({ errorClass: "forbidden" });

    state.problemTenantId = "t1";
    state.studioTenantId = "other-tenant";
    await expect(handlers.commit.handleCommitSession(req({ body: { studioId: "studio-1", sessionFile: "run.json" } }), reply()))
      .rejects.toMatchObject({ errorClass: "forbidden" });
  });

  it("covers ResolveQuestion not-found, stale-write, bad-response, and remember paths", async () => {
    const handlers = await loadHandlers();
    state.question = null as any;
    await expect(handlers.resolve.handleResolveQuestion(req({ params: { id: "q1" }, body: { questionId: "q1" } }), reply())).rejects.toMatchObject({
      errorClass: "not_found",
    });

    state.question = { id: "q1", tenantId: "t1", problemId: "p1", question: "Q?", status: "open", version: 1 };
    state.updatedQuestion = null as any;
    await expect(handlers.resolve.handleResolveQuestion(req({ params: { id: "q1" }, body: { questionId: "q1" } }), reply())).rejects.toMatchObject({
      errorClass: "version_conflict",
    });

    state.updatedQuestion = { id: "q1", tenantId: "t1", problemId: "p1", question: "Q?", status: "resolved", version: 2 };
    state.responseOk = false;
    await expect(handlers.resolve.handleResolveQuestion(req({ params: { id: "q1" }, body: { questionId: "q1" } }), reply())).rejects.toMatchObject({
      errorClass: "internal_error",
    });

    state.responseOk = true;
    const res = reply();
    await expect(handlers.resolve.handleResolveQuestion(req({ headers: { "idempotency-key": "k" }, params: { id: "q1" }, body: { questionId: "q1" } }), res)).resolves.toMatchObject({ id: "q1", status: "resolved" });
    expect(res.status).toBe(200);
    expect(rememberOutcome).toHaveBeenCalledWith("t1", "scope:u1", "k", 30, expect.any(Object), 200, "body-hash");
  });

  it("covers generated query validation, not-found, and list serialization paths", async () => {
    const handlers = await loadHandlers();
    state.queryOk = false;
    await expect(handlers.getSource.handleGetSource(req(), reply())).rejects.toMatchObject({
      errorClass: "validation_failed",
      message: "invalid request",
    });

    state.queryOk = true;
    state.source = null as any;
    await expect(handlers.getSource.handleGetSource(req(), reply())).rejects.toMatchObject({ errorClass: "not_found" });

    state.source = { id: "s1", tenantId: "t1", problemId: "p1", kind: "paper", citation: "C" };
    await expect(handlers.getSource.handleGetSource(req({ params: { id: "s1" } }), reply())).resolves.toMatchObject({ id: "s1" });
    await expect(handlers.listClaims.handleListClaimsForProblem(req({ params: { problemId: "p1" }, query: undefined }), reply())).resolves.toMatchObject({ items: [{ id: "claim-1", createdAt: "2026-01-01T00:00:00.000Z" }] });
    await expect(handlers.listFacts.handleListFactsForProblem(req({ params: { problemId: "p1" }, query: undefined }), reply())).resolves.toMatchObject({ items: [{ id: "fact-1" }] });
    await expect(handlers.listSources.handleListSourcesForProblem(req({ params: { problemId: "p1" }, query: undefined }), reply())).resolves.toMatchObject({ items: [{ id: "source-1" }] });
    await expect(handlers.listStudios.handleListStudiosForProblem(req({ params: { problemId: "p1" }, query: undefined }), reply())).resolves.toMatchObject({ items: [{ id: "studio-1" }] });
  });
});
