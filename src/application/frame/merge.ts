// POST /problems/:id/merge — ADR-0014, "Merging Maps" (VISION v2).
// Union by content hash (the dedup canonical hash), attribution preserved in
// provenance, merged claims arrive with their RECORD (status travels; session
// acceptance does not — dispositions are per-session and default unreviewed),
// conflict checks run at merge, and the inputs are preserved untouched.
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { currentDb } from "../../generated/db.js";
import { claimRelationships, claims, problems } from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod, validationErrorFromRules } from "../errors/validation.js";
import { findPotentialConflicts } from "../../domain/frame-core.js";
import { ANY, WRITE_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";

const bodySchema = z.object({ fromProblemId: z.string().min(1) }).strict();

async function mergeProblem(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "MergeProblem");
  const targetId = (req.params as { id: string }).id;
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) throw validationErrorFromZod(parsed.error);
  const sourceId = parsed.data.fromProblemId;
  if (sourceId === targetId) {
    throw validationErrorFromRules("a problem cannot be merged into itself", ["self-merge"], {
      path: "/fromProblemId",
      rule: "self-merge",
      law: "VISION:merge",
      remediation: { action: "abandon" },
    });
  }

  return withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const load = async (id: string) => {
      const rows = await db.select().from(problems).where(eq(problems.id, id)).limit(1);
      if (!rows.length) throw Errors.notFound({ resource: "Problem", id });
      enforceTenant(String(rows[0].tenantId), req.tenant as NonNullable<typeof req.tenant>);
      return rows[0] as Record<string, unknown>;
    };
    const target = await load(targetId);
    await load(sourceId);

    const targetClaims = (await db.select().from(claims).where(eq(claims.problemId, targetId))) as Array<
      Record<string, unknown>
    >;
    const sourceClaims = (await db.select().from(claims).where(eq(claims.problemId, sourceId))) as Array<
      Record<string, unknown>
    >;
    const targetHashes = new Set(
      targetClaims.map((c) => String(c.canonicalHashValue ?? "")).filter((h) => h !== ""),
    );

    const now = new Date();
    let merged = 0;
    let deduplicated = 0;
    const copies: Array<Record<string, unknown>> = [];
    for (const row of sourceClaims) {
      const hash = String(row.canonicalHashValue ?? "");
      if (hash !== "" && targetHashes.has(hash)) {
        deduplicated += 1;
        continue;
      }
      const copy: Record<string, unknown> = {
        ...row,
        id: randomUUID(),
        problemId: targetId,
        // Merge grants PROVENANCE, not acceptance: attribution names every run.
        provenanceSourceLabel: `merged from problem ${sourceId} (claim ${String(row.id)})${
          row.provenanceSourceLabel ? `; ${String(row.provenanceSourceLabel)}` : ""
        }`,
        dirty: true,
        dirtiedAt: now,
        createdAt: now,
        updatedAt: now,
        version: 1,
      };
      await db.insert(claims).values(copy);
      copies.push(copy);
      merged += 1;
      if (hash !== "") targetHashes.add(hash);
    }

    // Conflict checks run AT merge — two honest maps of one territory is
    // exactly where contradictions surface.
    const relationshipRows = (await db
      .select({ fromClaimId: claimRelationships.fromClaimId, toClaimId: claimRelationships.toClaimId, type: claimRelationships.type })
      .from(claimRelationships)
      .where(eq(claimRelationships.problemId, targetId))) as Array<{ fromClaimId: string; toClaimId: string; type: string }>;
    const finalClaims = [...targetClaims, ...copies].map((c) => ({
      id: String(c.id),
      subject: c.subject == null ? null : String(c.subject),
      predicate: c.predicate == null ? null : String(c.predicate),
      object: c.object == null ? null : String(c.object),
    }));
    const potentialConflicts = findPotentialConflicts(
      finalClaims,
      relationshipRows.filter((r) => r.type === "contradicts").map((r) => [r.fromClaimId, r.toClaimId]),
    );

    await enqueueEvent(
      "ProblemsMerged",
      { targetProblemId: targetId, fromProblemId: sourceId, merged, deduplicated, potentialConflicts: potentialConflicts.length },
      String(target.tenantId),
      db,
    );

    reply.code(200);
    return {
      targetProblemId: targetId,
      fromProblemId: sourceId,
      merged,
      deduplicated,
      potentialConflicts,
      mergedAt: now.toISOString(),
    };
  });
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;
  components["MergeResult"] = {
    type: "object",
    required: ["targetProblemId", "fromProblemId", "merged", "deduplicated", "potentialConflicts", "mergedAt"],
    properties: {
      targetProblemId: { type: "string" },
      fromProblemId: { type: "string" },
      merged: { type: "integer" },
      deduplicated: { type: "integer" },
      potentialConflicts: {
        type: "array",
        items: {
          type: "object",
          required: ["claimIds", "subject", "predicate"],
          properties: {
            claimIds: { type: "array", items: { type: "string" } },
            subject: { type: "string" },
            predicate: { type: "string" },
          },
        },
      },
      mergedAt: { type: "string", format: "date-time" },
    },
  };
  paths["/problems/{id}/merge"] = {
    post: {
      operationId: "MergeProblem",
      summary: "Merge another problem's claims into this one — union by content, never by name",
      description:
        "ADR-0014 (VISION v2 'Merging Maps'). Claims union by canonical content hash: duplicates " +
        "deduplicate with attribution; new claims copy with provenance naming the source problem and " +
        "claim, arrive dirty (review queue) and unreviewed in every session — merge grants provenance, " +
        "not acceptance. Conflict checks run at merge (subject-key collisions reported). The source " +
        "problem is preserved untouched. Scope: claims are the map's nodes; full-graph merge " +
        "(evidence, sets, obstructions) is recorded future work.",
      tags: ["Problem"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["fromProblemId"],
              properties: { fromProblemId: { type: "string" } },
              additionalProperties: false,
            },
          },
        },
      },
      responses: {
        "200": {
          description: "The merge report",
          content: { "application/json": { schema: { $ref: "#/components/schemas/MergeResult" } } },
        },
        "404": { description: "Unknown problem" },
        "422": { description: "Self-merge refused" },
      },
    },
  };
}

export function registerMergeRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("MergeProblem", WRITE_ROLES);
  app.post("/problems/:id/merge", mergeProblem);
  injectOpenApi();
}
