// ADR-0005 — POST /quotations/{id}/resolve: check a quotation against the
// source its sourceLocator cites (doc-ray sentence slice or scrapper capture)
// and record the outcome as auditable data:
//   • the quotation is stamped (resolvedAt / resolvedMatch / resolvedDigest),
//   • a GT-4 GateRecord (reference gate, TL:STO) carries the query and the
//     match/mismatch result — the Verification Law's tool call, persisted,
//   • a QuotationResolved outbox event reports what happened.
// An unreachable or unconfigured source is an error and records NOTHING: a
// gate record without a real tool call would itself violate the law.
//
// The external fetch deliberately runs OUTSIDE any database transaction — a
// held connection across a slow third-party round-trip would starve the pool.
// Read (txn) → fetch (no txn) → write (txn); the three writes stay atomic.

import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";

import { currentDb } from "../../generated/db.js";
import { gateRecords, quotations } from "../../generated/db/schema.js";
import { enqueueEvent } from "../../generated/outbox.js";
import { Errors } from "../errors/factories.js";
import { withRequestTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { ANY, WRITE_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";
import { sourceLocatorSchema } from "../../domain/source-locator.js";
import {
  fetchSourceSpan,
  quotationBodyMatchesSpan,
  SourceResolverError,
} from "../../infrastructure/source-resolver.js";
import { tenantSourceOptions } from "./tenant-source-config.js";

async function resolveQuotation(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "ResolveQuotation");
  const quotationId = (req.params as { id: string }).id;

  const quotation = await withRequestTenant(req, async () => {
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
    if (!rows.length) throw Errors.notFound({ resource: "Quotation", id: quotationId });
    return rows[0] as { id: string; tenantId: string; problemId: string; body: string; sourceLocator: unknown };
  });

  // Persisted JSONB is untrusted until re-parsed (PALS) — a row predating a
  // schema tightening must fail here as a 422, not dispatch to the wrong system.
  const parsed = sourceLocatorSchema.safeParse(quotation.sourceLocator);
  if (!parsed.success) {
    throw Errors.validationFailed("quotation has no valid sourceLocator; set one before resolving", [
      { path: "/sourceLocator", value: quotation.sourceLocator ?? null, rule: "required-for-resolution" },
    ]);
  }

  let span: Awaited<ReturnType<typeof fetchSourceSpan>>;
  try {
    span = await fetchSourceSpan(parsed.data, await tenantSourceOptions(quotation.tenantId));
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

  await withRequestTenant(req, async () => {
    // Inside the tenant transaction: a throw rolls back all three writes.
    const db = ANY(currentDb());
    await db.insert(gateRecords).values({
      id: gateRecordId,
      tenantId: quotation.tenantId,
      problemId: quotation.problemId,
      gate: "GT-4",
      tool: "TL:STO",
      query: `${span.ref} ⊇ quotation ${quotation.id}?`,
      result: `${match ? "match" : "mismatch"} (span sha256 ${span.digest.slice(0, 12)}…)`,
      producesEvidence: "E:REF",
      createdAt: resolvedAt,
    });
    await db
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
      quotation.tenantId,
      db,
    );
  });

  reply.code(200);
  return {
    quotationId: quotation.id,
    match,
    digest: span.digest,
    gateRecordId,
    resolvedAt: resolvedAt.toISOString(),
  };
}

function injectOpenApi(): void {
  // Named component (not inline) so codegen consumers get a typed, validated
  // result — the same contract discipline as the CRUD registrar.
  const schemas = (openapi.components as { schemas: Record<string, unknown> }).schemas;
  schemas["ResolveQuotationResult"] = {
    type: "object",
    required: ["quotationId", "match", "digest", "gateRecordId", "resolvedAt"],
    properties: {
      quotationId: { type: "string" },
      match: { type: "boolean" },
      digest: { type: "string", description: "sha256 hex of the fetched span" },
      gateRecordId: { type: "string" },
      resolvedAt: { type: "string", format: "date-time" },
    },
  };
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
            "application/json": { schema: { $ref: "#/components/schemas/ResolveQuotationResult" } },
          },
        },
        "404": { description: "unknown quotation" },
        "422": { description: "quotation has no valid sourceLocator" },
        "502": { description: "source system unreachable or unconfigured — nothing recorded" },
      },
    },
  };
}

export function registerQuotationResolveRoute(app: FastifyInstance): void {
  registerPolicies("ResolveQuotation", WRITE_ROLES);
  injectOpenApi();
  app.post("/quotations/:id/resolve", resolveQuotation);
}
