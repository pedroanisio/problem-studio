// ADR-0005 — POST /quotations/{id}/resolve: check a quotation against the
// source its sourceLocator cites (doc-ray sentence slice or scrapper capture)
// and record the outcome as auditable data:
//   • the quotation is stamped (resolvedAt / resolvedMatch / resolvedDigest),
//   • a GT-4 GateRecord (reference gate, TL:STO) carries the query and the
//     match/mismatch result — the Verification Law's tool call, persisted,
//   • a QuotationResolved outbox event reports what happened.
// An unreachable or unconfigured source is an error and records NOTHING: a
// gate record without a real tool call would itself violate the law.

import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import { gateRecords, quotations } from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { Errors } from "../errors/factories.js";
import { authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import {
  fetchSourceSpan,
  quotationBodyMatchesSpan,
  SourceResolverError,
  type SourceLocator,
} from "../../infrastructure/source-resolver.js";

const ANY = (x: unknown) => x as any;
const WRITE_ROLES = ["researcher", "admin"];

function rolesInclude(ctx: Record<string, unknown>, allowed: string[]): boolean {
  const subject = ctx["subject"] as { roles?: unknown } | undefined;
  const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
  return allowed.some((r) => roles.includes(r));
}

async function resolveQuotation(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "ResolveQuotation");

  return withRequestTenant(req, async () => {
    const quotationId = (req.params as { id: string }).id;
    const rows = await ANY(
      currentDb()
        .select({
          id: quotations.id,
          tenantId: quotations.tenantId,
          problemId: quotations.problemId,
          body: quotations.body,
          sourceLocator: quotations.sourceLocator,
        })
        .from(quotations),
    )
      .where(eq(quotations.id, quotationId))
      .limit(1);
    if (!rows.length) throw Errors.notFound("Quotation not found");
    const quotation = rows[0] as {
      id: string;
      tenantId: string;
      problemId: string;
      body: string;
      sourceLocator: unknown;
    };

    if (!quotation.sourceLocator || typeof quotation.sourceLocator !== "object") {
      throw Errors.validationFailed("quotation has no sourceLocator; set one before resolving", [
        { path: "/sourceLocator", value: null, rule: "required-for-resolution" },
      ]);
    }
    const locator = quotation.sourceLocator as SourceLocator;

    let span: Awaited<ReturnType<typeof fetchSourceSpan>>;
    try {
      span = await fetchSourceSpan(locator);
    } catch (error) {
      if (error instanceof SourceResolverError) {
        // Nothing was checked — record nothing (no gate record without a tool call).
        throw Errors.externalServiceFailed(
          `source resolution failed (${error.system}, ${error.reason}): ${error.message}`,
        );
      }
      throw error;
    }

    const match = quotationBodyMatchesSpan(quotation.body, span.text);
    const resolvedAt = new Date();
    const gateRecordId = randomUUID();
    const tenantId = quotation.tenantId;

    // withRequestTenant already runs this handler inside the tenant-bound
    // transaction (currentDb() resolves to it), so the three writes below are
    // atomic: any throw rolls back the gate record, the stamp, and the event.
    const tx = currentDb() as any;
    {
      await tx.insert(gateRecords).values({
        id: gateRecordId,
        ...(tenantId ? { tenantId } : {}),
        problemId: quotation.problemId,
        gate: "GT-4",
        tool: "TL:STO",
        query: `${span.ref} ⊇ quotation ${quotation.id}?`,
        result: `${match ? "match" : "mismatch"} (span sha256 ${span.digest.slice(0, 12)}…)`,
        producesEvidence: "E:REF",
        createdAt: resolvedAt,
      });
      await tx
        .update(quotations)
        .set({ resolvedAt, resolvedMatch: match, resolvedDigest: span.digest, updatedAt: resolvedAt })
        .where(eq(quotations.id, quotation.id));
      await enqueueEvent(
        "QuotationResolved",
        {
          quotationId: quotation.id,
          problemId: quotation.problemId,
          system: span.system,
          ref: span.ref,
          match,
          digest: span.digest,
          gateRecordId,
        },
        tenantId,
        tx,
      );
    }

    reply.code(200);
    return {
      quotationId: quotation.id,
      match,
      digest: span.digest,
      gateRecordId,
      resolvedAt: resolvedAt.toISOString(),
    };
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, any>;
  paths["/quotations/{id}/resolve"] = {
    post: {
      operationId: "ResolveQuotation",
      summary: "Resolve a quotation against its cited source (doc-ray / scrapper)",
      description:
        "Fetches the span the quotation's sourceLocator cites — a doc-ray sentence slice or a " +
        "scrapper capture — checks that the quotation body occurs in it (whitespace-insensitive), " +
        "stamps resolvedAt/resolvedMatch/resolvedDigest on the quotation, and mints a GT-4 " +
        "GateRecord (tool TL:STO, producesEvidence E:REF) recording the query and the result. " +
        "An unreachable or unconfigured source system fails with a dependency error and records nothing.",
      tags: ["frame_core"],
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "Resolution outcome (recorded on the quotation and as a gate record)",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["quotationId", "match", "digest", "gateRecordId", "resolvedAt"],
                properties: {
                  quotationId: { type: "string" },
                  match: { type: "boolean" },
                  digest: { type: "string", description: "sha256 hex of the fetched span" },
                  gateRecordId: { type: "string" },
                  resolvedAt: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
        "404": { description: "unknown quotation" },
        "422": { description: "quotation has no sourceLocator" },
        "502": { description: "source system unreachable or unconfigured — nothing recorded" },
      },
    },
  };
}

export function registerQuotationResolveRoute(app: FastifyInstance): void {
  POLICIES["ResolveQuotation"] = { schemes: ["bearerAuth"], combinator: "one_of" };
  ROLE_PREDICATES["ResolveQuotation"] = (ctx) => rolesInclude(ctx, WRITE_ROLES);
  injectOpenApi();
  app.post("/quotations/:id/resolve", resolveQuotation);
}
