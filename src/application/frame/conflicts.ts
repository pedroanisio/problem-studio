// POST /claim-relationships/:id/resolve-conflict — ADR-0014.
// Contradiction is an event; resolution is an act: scope repair first (one
// side was true of its source/time/environment), supersession next,
// refutation last (reserved for claims false within their own stated scope).
// The resolution is recorded on the contradicts edge itself so the conflict
// cannot silently recur, and quarantine lifts only when a claim has no OTHER
// unresolved conflict.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, eq, isNull, ne, or, inArray } from "drizzle-orm";
import { z } from "zod";

import { currentDb } from "../../generated/db.js";
import { claimRelationships, claims } from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { recordSystemClaimMutation } from "../audit/system-audit.js";
import { recomputeVerdictsForClaims } from "./verdict.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod, validationErrorFromRules } from "../errors/validation.js";
import { ANY, WRITE_ROLES, registerPolicies, routePreamble, serializeRow } from "../route-helpers.js";

const bodySchema = z
  .object({
    resolution: z.enum(["scope-repair", "supersession", "refutation"]),
    note: z.string().min(1).optional(),
  })
  .strict();

async function resolveConflict(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "ResolveClaimConflict");
  const relationshipId = (req.params as { id: string }).id;
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);

  return withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const rows = await db.select().from(claimRelationships).where(eq(claimRelationships.id, relationshipId)).limit(1);
    if (!rows.length) throw Errors.notFound({ resource: "ClaimRelationship", id: relationshipId });
    const relationship = rows[0] as Record<string, unknown>;
    enforceTenant(String(relationship.tenantId), req.tenant as NonNullable<typeof req.tenant>);
    if (String(relationship.type) !== "contradicts") {
      throw validationErrorFromRules(
        "only a contradicts relationship carries a conflict to resolve",
        ["not a conflict edge"],
        { path: "/id", rule: "conflict-edge-required", law: "VISION:contradiction", remediation: { action: "abandon" } },
      );
    }
    if (relationship.conflictResolution != null) {
      throw validationErrorFromRules(
        `this conflict is already resolved (${String(relationship.conflictResolution)}) — a recurrence is a NEW contradicts edge`,
        ["conflict already resolved"],
        { path: "/id", rule: "conflict-already-resolved", law: "VISION:contradiction", remediation: { action: "abandon" } },
      );
    }

    const resolvedAt = new Date();
    const updated = await db
      .update(claimRelationships)
      .set({ conflictResolution: parsed.data.resolution, conflictResolvedAt: resolvedAt, updatedAt: resolvedAt })
      .where(eq(claimRelationships.id, relationshipId))
      .returning();

    // Lift quarantine per party — only when no OTHER unresolved conflict holds it.
    const parties = [String(relationship.fromClaimId), String(relationship.toClaimId)];
    for (const claimId of parties) {
      const others = await db
        .select({ id: claimRelationships.id })
        .from(claimRelationships)
        .where(
          and(
            eq(claimRelationships.type, "contradicts"),
            isNull(claimRelationships.conflictResolution),
            ne(claimRelationships.id, relationshipId),
            or(eq(claimRelationships.fromClaimId, claimId), eq(claimRelationships.toClaimId, claimId)),
          ),
        );
      if ((others as unknown[]).length === 0) {
        await db.update(claims).set({ quarantined: false }).where(eq(claims.id, claimId));
        // ADR-0028 (A7): the mirror of raising it. An audit trail that records
        // the imposition and not the release answers "why is this claim held?"
        // and not "who let it go?" — and the second question is the one asked
        // when a claim turns out to have been usable all along.
        await recordSystemClaimMutation(
          {
            claimId,
            tenantId: String(relationship.tenantId),
            actor: "conflict",
            axis: "quarantine",
            law: "VISION:contradiction",
            previousQuarantined: true,
            newQuarantined: false,
            reason:
              `contradiction resolved (${parsed.data.resolution}) on ${relationshipId}: no other `
              + `unresolved conflict holds this claim, so it is usable as a premise again`,
            metadata: {
              problemId: String(relationship.problemId),
              relationshipId,
              resolution: parsed.data.resolution,
            },
            changedAt: new Date(),
          },
          db as never,
        );
      }
    }

    // ADR-0035: a released claim may back a clause again; the verdict follows.
    await recomputeVerdictsForClaims(parties, db);

    await enqueueEvent(
      "ClaimConflictResolved",
      {
        relationshipId,
        problemId: String(relationship.problemId),
        claimIds: parties,
        resolution: parsed.data.resolution,
        ...(parsed.data.note ? { note: parsed.data.note } : {}),
      },
      String(relationship.tenantId),
      db,
    );

    reply.code(200);
    return serializeRow(updated[0] as Record<string, unknown>);
  });
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  paths["/claim-relationships/{id}/resolve-conflict"] = {
    post: {
      operationId: "ResolveClaimConflict",
      summary: "Resolve a contradiction: scope repair first, refutation last",
      description:
        "ADR-0014. A contradicts edge quarantines both claims (unusable as premises). Resolution is " +
        "recorded on the edge itself — 'scope-repair' (one side was true of its source/time/environment), " +
        "'supersession', or 'refutation' (reserved for claims false within their own stated scope). " +
        "Quarantine lifts per claim only when no other unresolved conflict holds it. An already-resolved " +
        "conflict refuses re-resolution: a recurrence is a NEW contradicts edge.",
      tags: ["Claim"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["resolution"],
              properties: {
                resolution: { type: "string", enum: ["scope-repair", "supersession", "refutation"] },
                note: { type: "string" },
              },
              additionalProperties: false,
            },
          },
        },
      },
      responses: {
        "200": { description: "The resolved relationship" },
        "404": { description: "Unknown relationship" },
        "422": { description: "Not a conflict edge, or already resolved" },
      },
    },
  };
}

export function registerConflictRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("ResolveClaimConflict", WRITE_ROLES);
  app.post("/claim-relationships/:id/resolve-conflict", resolveConflict);
  injectOpenApi();
}
