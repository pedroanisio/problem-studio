// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 1a review/resolve surface — the human-decision endpoints that
// consume the semantic dedup tier's `entity_equivalence` verdicts.
//
//   GET  /dedup-reviews                 → the pending queue (flagged, unresolved)
//   POST /dedup-reviews/:id/resolve     → merge (supersede source by target) | kept_distinct
//
// ARCHITECTURAL CONTRACT (PALS's LAW) — the request body is untrusted: it is
// Zod-validated before any write, and the actor (reviewedByAgentId) is declared
// explicitly, never inferred from the auth principal (CLAUDE.md Rule 2).
//
// `merged` reuses the §6.2 supersession+audit semantics: it transitions the
// SOURCE claim to `superseded` (supersededBy = target) and appends a
// claim_audit_log row, atomically with marking the verdict resolved. Facts have
// no supersession column, so `merged` is claims-only; facts resolve as
// `kept_distinct` (or are deleted out of band).

import { randomUUID } from "node:crypto";

import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { currentDb, withCurrentTransaction } from "../generated/db.js";
import { Errors } from "./errors/factories.js";
import { authenticate } from "../generated/middleware/auth.js";
import { rateLimit } from "../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../generated/middleware/rbac.js";
import { openapi } from "../generated/openapi.js";
import { claimAuditLog, claims, deduplicationResults } from "../generated/db/schema.js";

const ANY = (x: unknown) => x as any;
const WRITE_ROLES = ["researcher", "admin"];
const READ_ROLES = ["viewer", "researcher", "admin"];

function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Date ? v.toISOString() : v;
  return out;
}

function rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

function registerPolicies(op: string, roles: string[]): void {
  POLICIES[op] = { schemes: ["bearerAuth"], combinator: "one_of" };
  ROLE_PREDICATES[op] = (ctx) => rolesInclude(ctx, roles);
}

const ResolveBody = z
  .object({
    outcome: z.enum(["merged", "kept_distinct"]),
    reviewedByAgentId: z.string().min(1),
    note: z.string().min(1).optional(),
  })
  .strict();

/** GET /dedup-reviews — verdicts flagged for human review and not yet resolved. */
async function listPending(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "ListDedupReviews");

  return withRequestTenant(req, async () => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const limit = Math.min(Math.max(Number(q.limit ?? 50) || 50, 1), 200);
    const offset = Math.max(Number(q.offset ?? 0) || 0, 0);

    const rows = await ANY(currentDb().select().from(deduplicationResults))
      .where(and(eq(deduplicationResults.humanReviewRequired, true), isNull(deduplicationResults.reviewOutcome)))
      .orderBy(desc(deduplicationResults.checkedAt))
      .limit(limit)
      .offset(offset);

    const items = (rows as Record<string, unknown>[]).map(serializeRow);
    reply.code(200);
    return { items, nextCursor: items.length === limit ? String(offset + limit) : null };
  });
}

/** POST /dedup-reviews/:id/resolve — resolve a flagged verdict (merge | kept_distinct). */
async function resolve(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "ResolveDedupReview");

  const id = (req.params as { id: string }).id;
  const parsed = ResolveBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);
  const { outcome, reviewedByAgentId, note } = parsed.data;

  return withRequestTenant(req, async () => {
    const updated = await withCurrentTransaction(async (tx) => {
      const found = await ANY(tx.select().from(deduplicationResults))
        .where(eq(deduplicationResults.id, id))
        .limit(1);
      if (!found.length) throw Errors.notFound("dedup review not found");
      const dr = found[0] as Record<string, unknown>;

      if (dr.reviewOutcome != null) {
        throw Errors.invalidStateTransition(`dedup review ${id} is already resolved (${dr.reviewOutcome})`, ["merged", "kept_distinct"]);
      }
      if (dr.humanReviewRequired !== true) {
        throw Errors.validationFailed(`dedup review ${id} was not flagged for human review`);
      }

      if (outcome === "merged") {
        if (dr.sourceTable !== "claims") {
          throw Errors.validationFailed(
            `merge resolution is supported for claims only; ${String(dr.sourceTable)} rows have no supersession — resolve as kept_distinct`,
          );
        }
        if (dr.targetId == null) {
          throw Errors.validationFailed("cannot merge: this verdict has no target to supersede into");
        }
        const src = await ANY(tx.select().from(claims)).where(eq(claims.id, dr.sourceId as string)).limit(1);
        if (!src.length) throw Errors.notFound("source claim no longer exists");
        const previousState = (src[0] as Record<string, unknown>).lifecycleStatus ?? null;

        // Supersede the source by the target, audited (§6.2 semantics). Idempotent
        // if the source is already superseded.
        if (previousState !== "superseded") {
          const reason = note ?? `merged as duplicate of ${String(dr.targetId)} (dedup review ${id})`;
          await ANY(tx.update(claims))
            .set({
              lifecycleStatus: "superseded",
              supersededBy: dr.targetId,
              supersededAt: new Date(),
              supersessionReason: reason,
              updatedAt: new Date(),
              version: sql`${claims.version} + 1`,
            })
            .where(eq(claims.id, dr.sourceId as string));
          await ANY(tx.insert(claimAuditLog)).values({
            id: randomUUID(),
            tenantId: (src[0] as Record<string, unknown>).tenantId ?? dr.tenantId ?? null,
            claimId: dr.sourceId,
            previousState,
            newState: "superseded",
            changedByAgentId: reviewedByAgentId,
            changedAt: new Date(),
            reason,
            metadata: { dedupResultId: id, targetId: dr.targetId },
          });
        }
      }

      const rows = await ANY(tx.update(deduplicationResults))
        .set({
          reviewOutcome: outcome,
          reviewedByAgentId,
          reviewedAt: new Date(),
          reviewNote: note ?? null,
          humanReviewRequired: false,
        })
        .where(eq(deduplicationResults.id, id))
        .returning();
      return rows[0] as Record<string, unknown>;
    });

    reply.code(200);
    return serializeRow(updated);
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  const obj = { type: "object", additionalProperties: true };
  paths["/dedup-reviews"] = {
    get: {
      operationId: "ListDedupReviews",
      summary: "List dedup verdicts pending human review (FRAME Phase 1a)",
      tags: ["dedup-review"],
      parameters: [
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 } },
        { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } },
      ],
      responses: {
        "200": {
          description: "Pending review queue",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { items: { type: "array", items: obj }, nextCursor: { type: ["string", "null"] } },
                required: ["items"],
              },
            },
          },
        },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
      },
    },
  };
  paths["/dedup-reviews/{id}/resolve"] = {
    post: {
      operationId: "ResolveDedupReview",
      summary: "Resolve a flagged dedup verdict — merge (supersede) or keep distinct",
      tags: ["dedup-review"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                outcome: { type: "string", enum: ["merged", "kept_distinct"] },
                reviewedByAgentId: { type: "string" },
                note: { type: "string" },
              },
              required: ["outcome", "reviewedByAgentId"],
            },
          },
        },
      },
      responses: {
        "200": { description: "Resolved", content: { "application/json": { schema: obj } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
        "409": { description: "invalid_state_transition (already resolved)", content: problem },
        "422": { description: "validation_failed", content: problem },
      },
    },
  };
}

/** Register the FRAME Phase 1a review/resolve routes + their RBAC policies. */
export function registerDedupReviewRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("ListDedupReviews", READ_ROLES);
  registerPolicies("ResolveDedupReview", WRITE_ROLES);
  app.get("/dedup-reviews", listPending);
  app.post("/dedup-reviews/:id/resolve", resolve);
  injectOpenApi();
}
