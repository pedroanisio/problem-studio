// HUMAN-OWNED (src/application extension zone).
// Wires the uniform frame_core CRUD surface into the app:
//   1. Registers POST/GET(list)/GET(:id)/PATCH/DELETE for every entity.
//   2. Registers RBAC policies for each generated operation (writers require
//      researcher|admin; readers also admit viewer) — without this, authorize()
//      treats unknown operations as ungated (rbac.ts) and the endpoints would
//      skip role enforcement.
//   3. Injects the endpoints into the served OpenAPI document so /openapi.json,
//      /docs, and /redoc reflect the new tables.
//
// Called from buildApp() AFTER registerRoutes() (see buildApp.ts).

import { getTableColumns } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { ERROR_REGISTRY, type ErrorClass , REMEDIATION_ACTIONS } from "../../generated/errors.js";
import { openapi } from "../../generated/openapi.js";
import { APPLICATION_AUTH_SCHEMES } from "../../generated/middleware/auth.js";

import { PII_FIELDS_BY_ENTITY } from "../../generated/piiRegistry.js";
import { ENTITIES, type EntityDef } from "./entities.js";
import { LIST_MAX_LIMIT, listProblemScoped, makeCrudHandlers } from "./factory.js";
import { registerPolicies } from "../route-helpers.js";

const WRITE_ROLES = ["researcher", "admin"];
const READ_ROLES = ["viewer", "researcher", "admin"];


type ErrorResponseScope =
  | "write"
  | "read"
  | "get"
  | "update"
  | "delete"
  | "commandWrite"
  | "commandReferenceWrite"
  | "commandResolve";

const PROBLEM_REF = {
  content: {
    "application/problem+json": {
      schema: { $ref: "#/components/schemas/ProblemDetails" },
    },
  },
};

const ERROR_SCOPE: Record<ErrorResponseScope, ErrorClass[]> = {
  write: ["unauthorized", "forbidden", "idempotency_conflict", "duplicate_resource", "reference_not_found", "validation_failed"],
  read: ["unauthorized", "forbidden"],
  get: ["unauthorized", "forbidden", "not_found"],
  // precondition_failed (412) rides every conditional write: a malformed
  // If-Match, or one supplied for a resource that carries no row version.
  update: [
    "unauthorized",
    "forbidden",
    "not_found",
    "version_conflict",
    "precondition_failed",
    "reference_not_found",
    "validation_failed",
  ],
  delete: ["unauthorized", "forbidden", "not_found", "version_conflict", "precondition_failed"],
  commandWrite: ["unauthorized", "forbidden", "rate_limited", "idempotency_conflict", "validation_failed"],
  commandReferenceWrite: [
    "unauthorized",
    "forbidden",
    "rate_limited",
    "idempotency_conflict",
    "reference_not_found",
    "validation_failed",
  ],
  commandResolve: [
    "unauthorized",
    "forbidden",
    "rate_limited",
    "idempotency_conflict",
    "not_found",
    "version_conflict",
    "precondition_failed",
    "validation_failed",
  ],
};

export function errorResponsesFor(scope: ErrorResponseScope): Record<string, unknown> {
  const grouped = new Map<number, ErrorClass[]>();
  for (const errorClass of ERROR_SCOPE[scope]) {
    const row = ERROR_REGISTRY[errorClass];
    grouped.set(row.status, [...(grouped.get(row.status) ?? []), errorClass]);
  }
  return Object.fromEntries(
    [...grouped.entries()].map(([status, classes]) => [
      String(status),
      {
        description: classes.map((c) => `${c} (${ERROR_REGISTRY[c].code})`).join(" | "),
        ...PROBLEM_REF,
      },
    ]),
  );
}

export function buildProblemDetailsSchema(): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: true,
    properties: {
      type: { type: "string", format: "uri", description: "URI reference identifying the error class." },
      title: { type: "string", description: "Stable, human-readable error class." },
      status: { type: "integer", description: "HTTP status code." },
      detail: {
        type: "string",
        description:
          "Human-readable explanation specific to this occurrence. For the human reviewer only — "
          + "an agent branches on `code`, `law` and `violations[]`, never on this string.",
      },
      instance: { type: "string", description: "Request or trace identifier." },
      code: { type: "string", enum: Object.values(ERROR_REGISTRY).map((row) => row.code) },
      retryable: { type: "boolean" },
      retryAfter: { type: "integer", minimum: 0 },
      law: {
        type: ["string", "null"],
        description:
          "The governing FRAME invariant the write violated — an enforced-invariant id (`C2` the "
          + "Verification Law, `C5` the acyclic claim DAG), an ADR rule id "
          + "(`ADR-0003:claim-transition-matrix`), or `reference-policy:STRICT`. Null when the "
          + "rejection is not governed by a named law.",
      },
      violations: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            path: { type: "string", description: "JSON Pointer into the request body." },
            value: { description: "The offending value." },
            rule: {
              type: "string",
              description:
                "Stable identifier of the constraint that rejected the write "
                + "(e.g. `claim-transition-matrix`, `claim-dag-acyclic`, `falsifier-admission`). "
                + "Branch on this, not on `expected`.",
            },
            expected: { type: "string", description: "The constraint, stated for the human reviewer." },
            allowed: {
              type: "array",
              items: { type: "string" },
              description:
                "The legal target values, when the rule defines a closed set. An empty array means "
                + "the current state is terminal — no target is reachable.",
            },
            policy: { type: "string", enum: ["STRICT", "ADVISORY"] },
          },
          required: ["path", "rule"],
        },
      },
      remediation: {
        type: "object",
        additionalProperties: true,
        description: "The next step, keyed by `action`. Perform it, then retry iff `retryable`.",
        properties: {
          // The WHOLE vocabulary, not just the per-class defaults: the epistemic
          // actions are emitted as per-site overrides, so deriving this from
          // ERROR_REGISTRY would omit them and make a spec-validating consumer
          // reject a valid envelope.
          action: { type: "string", enum: [...REMEDIATION_ACTIONS] },
          allowed: {
            type: "array",
            items: { type: "string" },
            description: "For `legal_transition`: the reachable target states. Empty means terminal.",
          },
        },
        required: ["action"],
      },
    },
    required: ["type", "title", "status"],
    description: "RFC 9457 problem+json error envelope with FRAME agent-actionable extensions.",
  };
}

const COMMAND_ERROR_SCOPES: Record<string, ErrorResponseScope> = {
  "/sources": "commandWrite",
  "/studios": "commandWrite",
  "/studios/{id}/sessions": "commandReferenceWrite",
  "/questions": "commandWrite",
  "/questions/{id}/resolve": "commandResolve",
};

export function projectOpenApiErrorResponses(doc: {
  paths?: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
  components?: { schemas?: Record<string, unknown> };
}): void {
  doc.components ??= {};
  doc.components.schemas ??= {};
  doc.components.schemas.ProblemDetails = buildProblemDetailsSchema();

  for (const [path, scope] of Object.entries(COMMAND_ERROR_SCOPES)) {
    const operation = doc.paths?.[path]?.post;
    if (!operation) continue;
    const successResponses = Object.fromEntries(
      Object.entries(operation.responses ?? {}).filter(([status]) => status.startsWith("2")),
    );
    operation.responses = { ...successResponses, ...errorResponsesFor(scope) };

    // Commands that mutate a versioned row take the same conditional-write
    // contract as the CRUD surface — one contract, documented once, wherever
    // the row version is what makes the write safe.
    if (scope === "commandResolve") {
      const op = operation as Record<string, unknown>;
      const parameters = Array.isArray(op.parameters) ? op.parameters : [];
      if (!parameters.some((p) => (p as { name?: string }).name === "If-Match")) {
        op.parameters = [...parameters, IF_MATCH_PARAM];
      }
      for (const response of Object.values(successResponses)) {
        (response as Record<string, unknown>).headers = {
          ...((response as { headers?: Record<string, unknown> }).headers ?? {}),
          ...ETAG_HEADER,
        };
      }
      operation.responses = { ...successResponses, ...errorResponsesFor(scope) };
    }
  }
}

// ── OPTIMISTIC CONCURRENCY (RFC 7232) ────────────────────────────────────────
// The row's `version` IS its entity tag. Every read and every successful write
// returns it as an `ETag`; a write may echo it back in `If-Match` to make the
// write conditional. Declared here so the served document describes exactly
// what src/generated/middleware/concurrency.ts enforces.

const IF_MATCH_PARAM = {
  name: "If-Match",
  in: "header",
  required: false,
  description:
    "Conditional write (RFC 7232). Supply the `ETag` from the last read — `\"3\"`, `W/\"3\"`, or a bare "
    + "`3` — and the write applies only while the row is still at that version. A stale value is refused "
    + "with 409 `version_conflict` (retryable: re-read, re-apply, retry); a malformed value is refused "
    + "with 412 `precondition_failed`. OMITTING the header is legitimate and performs an unconditional "
    + "write — concurrent agents sharing a ledger should not omit it.",
  schema: { type: "string", pattern: '^(?:W/)?"?\\d+"?$' },
} as const;

const ETAG_HEADER = {
  ETag: {
    description: "The row's current `version`, quoted. Echo it in `If-Match` on the next write.",
    schema: { type: "string" },
  },
} as const;

/** Only rows that carry a `version` column can participate in OCC. */
function hasRowVersion(entity: EntityDef): boolean {
  return "version" in getTableColumns(entity.table);
}

type JsonSchema = Record<string, unknown>;

/** Zod → JSON Schema (OpenAPI 3.1). `unrepresentable: "any"` lets transform
 *  fields (e.g. numeric coercion) degrade to `{}` instead of throwing. */
function toJsonSchema(schema: z.ZodTypeAny): JsonSchema {
  const js = z.toJSONSchema(schema, { unrepresentable: "any" }) as JsonSchema;
  delete js.$schema;
  return js;
}

function annotatePiiProperties(schema: JsonSchema, entityName: string): void {
  const piiFields = PII_FIELDS_BY_ENTITY[entityName] ?? [];
  const properties = schema.properties as Record<string, unknown> | undefined;
  if (!properties) return;
  for (const field of piiFields) {
    const property = properties[field];
    if (property && typeof property === "object") {
      (property as Record<string, unknown>)["x-pii"] = true;
    }
  }
}

/**
 * Build the three component schemas for an entity from the SOURCE OF TRUTH
 * (its Zod create/update schemas + the Drizzle table columns):
 *   - `<Name>`        — the read/response shape (create fields + server-managed
 *                       id/createdAt/updatedAt/version that the table actually has)
 *   - `<Name>Create`  — POST request body
 *   - `<Name>Update`  — PATCH request body (all fields optional)
 * This replaces the former generic `{type:object}` placeholders so the served
 * OpenAPI describes every field, type, enum, and constraint.
 */
function entityComponentSchemas(entity: EntityDef): {
  read: JsonSchema;
  create: JsonSchema;
  update: JsonSchema;
} {
  const create = toJsonSchema(entity.create);
  const update = toJsonSchema(entity.update);
  if (entity.lifecycleAudit) {
    // The PATCH handler peels these off before strict validation (they feed
    // the audit table, not the row) and REQUIRES changedByAgentId for any
    // state transition — provenance is declared, never inferred. They must be
    // declared here or a spec-faithful consumer cannot author a transition.
    update.properties ??= {};
    const updateProps = update.properties as Record<string, unknown>;
    updateProps.changedByAgentId = {
      type: "string",
      description:
        "Audit provenance: the agent performing this change. REQUIRED whenever the PATCH " +
        `transitions a lifecycle/quality state (422 without it); recorded on the ${entity.name} audit log, never stored on the row.`,
    };
    updateProps.changeReason = {
      type: "string",
      description: "Optional audit note stored alongside the transition record.",
    };
  }
  const colKeys = new Set(Object.keys(getTableColumns(entity.table)));
  annotatePiiProperties(create, entity.name);
  annotatePiiProperties(update, entity.name);

  const props: Record<string, unknown> = {
    id: { type: "string", description: "Opaque identifier (UUID)." },
    ...((create.properties as Record<string, unknown>) ?? {}),
    ...(entity.serverReadFields ?? {}),
  };
  // ADR-0032: every read serializes the whole row (`serializeRow`), so the
  // service has always RETURNED tenant_id on every tenant-owned entity while
  // declaring it on none. Generated consumer schemas are non-strict, so they
  // dropped it silently — the caller got a clean object with the owning tenant
  // missing, and nothing reported a thing. Declared centrally rather than 46
  // times, because it comes from the column, not from any entity's decision.
  if (colKeys.has("tenantId")) {
    props.tenantId = {
      type: "string",
      description:
        "The owning tenant. Server-set from the credential and never writable; returned on every read so "
        + "an ops_admin cross-tenant query can tell rows apart.",
    };
  }
  for (const transient of entity.transientFields ?? []) delete props[transient];
  const readOptional = new Set(entity.readOptional ?? []);
  const excludedFromRequired = new Set([...readOptional, ...(entity.transientFields ?? [])]);
  const required: string[] = [
    "id",
    ...((create.required as string[]) ?? []).filter((f) => !excludedFromRequired.has(f)),
  ];
  if (colKeys.has("createdAt")) {
    props.createdAt = { type: "string", format: "date-time" };
    required.push("createdAt");
  }
  if (colKeys.has("updatedAt")) {
    props.updatedAt = { type: "string", format: "date-time" };
    required.push("updatedAt");
  }
  if (colKeys.has("version")) {
    props.version = { type: "integer", minimum: 1 };
    required.push("version");
  }
  const read: JsonSchema = {
    type: "object",
    title: entity.name,
    properties: props,
    required,
    additionalProperties: false,
  };
  annotatePiiProperties(read, entity.name);
  return { read, create, update };
}

function registerComponentSchemas(entity: EntityDef): void {
  const oa = openapi as unknown as { components?: { schemas?: Record<string, unknown> } };
  oa.components ??= {};
  oa.components.schemas ??= {};
  const { read, create, update } = entityComponentSchemas(entity);
  oa.components.schemas[entity.name] = read;
  oa.components.schemas[`${entity.name}Create`] = create;
  oa.components.schemas[`${entity.name}Update`] = update;
}

function injectOpenApi(entity: EntityDef): void {
  const paths = openapi.paths as Record<string, unknown>;
  const base = `/${entity.resource}`;
  const idParam = [{ name: "id", in: "path", required: true, schema: { type: "string" } }];
  const readRef = { $ref: `#/components/schemas/${entity.name}` };
  const createRef = { $ref: `#/components/schemas/${entity.name}Create` };
  const updateRef = { $ref: `#/components/schemas/${entity.name}Update` };
  const versioned = hasRowVersion(entity);
  const etagHeaders = versioned ? { headers: ETAG_HEADER } : {};
  const ifMatchParam = versioned ? [IF_MATCH_PARAM] : [];
  paths[base] = {
    post: {
      operationId: `Create${entity.name}`,
      summary: `Create ${entity.name} (frame_core CRUD)`,
      tags: ["frame_core"],
      requestBody: { required: true, content: { "application/json": { schema: createRef } } },
      responses: {
        "201": {
          description: "Created",
          ...etagHeaders,
          content: { "application/json": { schema: readRef } },
        },
        ...errorResponsesFor("write"),
      },
    },
    get: {
      operationId: `List${entity.name}`,
      summary: `List ${entity.name} (frame_core CRUD)`,
      tags: ["frame_core"],
      parameters: [
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: LIST_MAX_LIMIT } },
        { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } },
        // Declared only where the table has the column, because the handler
        // rejects any query parameter it cannot honour (factory.listQuerySchema
        // is .strict()). Doc, accepted query, and WHERE clause stay one surface.
        ...(listProblemScoped(entity)
          ? [
              {
                name: "problem_id",
                in: "query",
                description: "Restrict the page to rows belonging to this problem.",
                schema: { type: "string", minLength: 1 },
              },
            ]
          : []),
      ],
      responses: {
        "200": {
          description: "Success",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  items: { type: "array", items: readRef },
                  nextCursor: { type: ["string", "null"] },
                },
                required: ["items"],
              },
            },
          },
        },
        ...errorResponsesFor("read"),
      },
    },
  };
  paths[`${base}/{id}`] = {
    get: {
      operationId: `Get${entity.name}`,
      summary: `Get ${entity.name} (frame_core CRUD)`,
      tags: ["frame_core"],
      parameters: idParam,
      responses: {
        "200": {
          description: "Success",
          ...etagHeaders,
          content: { "application/json": { schema: readRef } },
        },
        ...errorResponsesFor("get"),
      },
    },
    patch: {
      operationId: `Update${entity.name}`,
      summary: `Update ${entity.name} (frame_core CRUD)`,
      tags: ["frame_core"],
      parameters: [...idParam, ...ifMatchParam],
      requestBody: { required: true, content: { "application/json": { schema: updateRef } } },
      responses: {
        "200": {
          description: "Updated",
          ...etagHeaders,
          content: { "application/json": { schema: readRef } },
        },
        ...errorResponsesFor("update"),
      },
    },
    delete: {
      operationId: `Delete${entity.name}`,
      summary: `Delete ${entity.name} (frame_core CRUD)`,
      tags: ["frame_core"],
      parameters: [...idParam, ...ifMatchParam],
      responses: {
        "204": { description: "Deleted" },
        ...errorResponsesFor("delete"),
      },
    },
  };
}

// OpenAPI paths + component schemas for the removed claim-lifecycle transition
// commands. They are no longer routed (see router.ts / the frame_core
// reconciliation), so leaving them in the served document would advertise
// phantom endpoints — surface without substance. Pruned at registration time.
const REMOVED_PATHS = [
  "/claims/{id}/submit",
  "/claims/{id}/verify",
  "/claims/{id}/contest",
  "/claims/{id}/refute",
  "/claims/{id}/supersede",
  "/claims/{id}/retract",
];
const REMOVED_SCHEMAS = [
  "SubmitClaimForVerificationCommand",
  "VerifyClaimCommand",
  "ContestClaimCommand",
  "RefuteClaimCommand",
  "SupersedeClaimCommand",
  "RetractClaimCommand",
  "ProposeClaimCommand",
  "CreateProblemCommand",
  "CreateFactCommand",
  "GetClaimQuery",
  "GetProblemQuery",
  "GetFactQuery",
];

function pruneRemovedOperations(): void {
  const paths = openapi.paths as Record<string, unknown>;
  for (const p of REMOVED_PATHS) delete paths[p];
  const schemas = (openapi as unknown as { components?: { schemas?: Record<string, unknown> } })
    .components?.schemas;
  if (schemas) for (const s of REMOVED_SCHEMAS) delete schemas[s];
}

/** POST /observations additionally fires the named watch (SURFACE_GAP_AUDIT
 *  §4.1); document the `firing` summary the 201 response carries. */
function documentObservationFiring(): void {
  const post = (openapi.paths as Record<string, any>)["/observations"]?.post;
  if (!post) return;
  post.description =
    (post.description ? `${post.description} ` : "") +
    "Creating an observation FIRES its watch condition atomically: unless the watch is dismissed, its status " +
    "becomes `triggered`, the effect's frontier/fact deltas are applied, a verdict-moving effect is checked " +
    "against the problem-verdict law (rejections are recorded, never silently applied), and a `WatchTriggered` " +
    "outbox event captures the outcome. The 201 response carries a `firing` summary alongside the row.";
  const created = post.responses?.["201"]?.content?.["application/json"];
  if (!created) return;
  created.schema = {
    allOf: [
      created.schema,
      {
        type: "object",
        properties: {
          firing: {
            type: "object",
            description: "Watch-firing outcome, applied atomically with this observation's insert.",
            required: ["watchId", "effect", "triggered", "watchStatus", "applied", "rejected"],
            properties: {
              watchId: { type: "string" },
              effect: { type: "string" },
              triggered: { type: "boolean" },
              watchStatus: { enum: ["pending", "triggered", "dismissed"] },
              applied: { type: "array", items: { type: "object", additionalProperties: true } },
              rejected: { type: "array", items: { type: "object", additionalProperties: true } },
            },
          },
        },
      },
    ],
  };
}

/** Register full CRUD for every frame_core entity. Idempotent per app instance. */
export function registerCrudRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  projectOpenApiErrorResponses(
    openapi as unknown as {
      paths?: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
      components?: { schemas?: Record<string, unknown> };
    },
  );

  for (const entity of ENTITIES) {
    const h = makeCrudHandlers(entity);
    const base = `/${entity.resource}`;

    // CRUD accepts both application auth schemes (bearer JWT + tenant API key).
    registerPolicies(`Create${entity.name}`, WRITE_ROLES, [...APPLICATION_AUTH_SCHEMES]);
    registerPolicies(`List${entity.name}`, READ_ROLES, [...APPLICATION_AUTH_SCHEMES]);
    registerPolicies(`Get${entity.name}`, READ_ROLES, [...APPLICATION_AUTH_SCHEMES]);
    registerPolicies(`Update${entity.name}`, WRITE_ROLES, [...APPLICATION_AUTH_SCHEMES]);
    registerPolicies(`Delete${entity.name}`, WRITE_ROLES, [...APPLICATION_AUTH_SCHEMES]);

    app.post(base, h.create);
    app.get(base, h.list);
    app.get(`${base}/:id`, h.get);
    app.patch(`${base}/:id`, h.update);
    app.delete(`${base}/:id`, h.remove);

    registerComponentSchemas(entity);
    injectOpenApi(entity);
  }
  pruneRemovedOperations();
  documentObservationFiring();
}

/** Resource paths owned by the CRUD layer — used to assert no route collisions. */
export const CRUD_RESOURCES = ENTITIES.map((e) => e.resource);
