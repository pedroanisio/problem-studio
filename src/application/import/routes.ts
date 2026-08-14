// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 4 (Scale) — bulk bibliographic import from arXiv / PubMed.
//
//   POST /problems/:id/import → fetch (or accept a rawFeed), parse to works,
//                                idempotently upsert by external_id.
//
// Body: { source: "arxiv"|"pubmed", rawFeed?, query?, ids?, maxResults? }
//   • rawFeed  — an already-retrieved feed; parsed directly (no network).
//   • query    — arXiv search query (used when rawFeed is absent).
//   • ids      — PubMed PMIDs (used when rawFeed is absent).
//
// PALS's LAW: feed content is untrusted. The pure parsers validate every record
// (title required, typed fields); each row is inserted defensively (a unique /
// constraint violation is recorded as `skipped`, never crashes the batch). Import
// is idempotent: a work whose external_id already exists is skipped.

import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { currentDb } from "../../generated/db.js";
import { Errors } from "../errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import { problems, works } from "../../generated/db/schema.js";
import { parseArxivAtom, parsePubmedSummary, type WorkImport } from "../../domain/bibliographic-import.js";
import { fetchArxiv, fetchPubmed } from "../../infrastructure/bibliographic-fetch.js";

const ANY = (x: unknown) => x as any;
const WRITE_ROLES = ["researcher", "admin"];

const ImportBody = z
  .object({
    source: z.enum(["arxiv", "pubmed"]),
    rawFeed: z.string().min(1).optional(),
    query: z.string().min(1).optional(),
    ids: z.array(z.string().min(1)).optional(),
    maxResults: z.coerce.number().int().positive().max(100).optional(),
  })
  .strict();

type FetchLike = typeof fetch;

/** Resolve the raw feed text: prefer rawFeed, else fetch from the source.
 *  `doFetch` is injectable so the fetch branches are unit-testable without network. */
export async function resolveFeed(
  body: z.infer<typeof ImportBody>,
  doFetch: FetchLike = fetch,
): Promise<string> {
  if (body.rawFeed) return body.rawFeed;
  if (body.source === "arxiv") {
    if (!body.query) throw Errors.validationFailed("arxiv import needs `query` or `rawFeed`");
    return fetchArxiv(body.query, body.maxResults ?? 10, undefined, doFetch);
  }
  if (!body.ids || body.ids.length === 0) {
    throw Errors.validationFailed("pubmed import needs `ids` or `rawFeed`");
  }
  return fetchPubmed(body.ids, undefined, doFetch);
}

async function importWorks(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "ImportBibliography");

  const problemId = (req.params as { problemId: string }).problemId;
  const parsed = ImportBody.safeParse(req.body ?? {});
  if (!parsed.success) throw Errors.validationFailed(parsed.error.message);

  await withRequestTenant(req, async () => {
    const prob = await ANY(currentDb().select().from(problems)).where(eq(problems.id, problemId)).limit(1);
    if (!prob.length) throw Errors.notFound({ resource: "Problem", id: problemId, path: "/problemId" });
  });

  const feed = await resolveFeed(parsed.data);
  const records: WorkImport[] = parsed.data.source === "arxiv" ? parseArxivAtom(feed) : parsePubmedSummary(feed);

  return withRequestTenant(req, async () => {
    const imported: Array<{ id: string; externalId: string; title: string }> = [];
    const skipped: Array<{ externalId: string; reason: string }> = [];

    for (const r of records) {
      const existing = await ANY(currentDb().select({ id: works.id }).from(works)).where(eq(works.externalId, r.externalId)).limit(1);
      if (existing.length) {
        skipped.push({ externalId: r.externalId, reason: "already imported" });
        continue;
      }
      const now = new Date();
      try {
        const row = await ANY(currentDb().insert(works))
          .values({
            id: randomUUID(),
            tenantId: req.tenant!.tenantId,
            kind: r.kind,
            title: r.title,
            authorsFreeText: r.authorsFreeText.length ? r.authorsFreeText : null,
            year: r.year,
            venue: r.venue,
            doi: r.doi,
            url: r.url,
            authority: r.source,
            externalId: r.externalId,
            createdAt: now,
            updatedAt: now,
            version: 1,
          })
          .returning();
        imported.push({ id: String(row[0].id), externalId: r.externalId, title: r.title });
      } catch (e) {
        // a unique (e.g. DOI) collision or constraint violation: skip, don't crash.
        skipped.push({ externalId: r.externalId, reason: e instanceof Error ? e.message.slice(0, 120) : "insert failed" });
      }
    }

    reply.code(200);
    return { source: parsed.data.source, parsed: records.length, importedCount: imported.length, skippedCount: skipped.length, imported, skipped };
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  paths["/problems/{problemId}/bibliography/import"] = {
    post: {
      operationId: "ImportBibliography",
      summary: "Bulk-import works from arXiv / PubMed (FRAME Phase 4)",
      tags: ["import"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                source: { type: "string", enum: ["arxiv", "pubmed"] },
                rawFeed: { type: "string" },
                query: { type: "string" },
                ids: { type: "array", items: { type: "string" } },
                maxResults: { type: "integer" },
              },
              required: ["source"],
            },
          },
        },
      },
      responses: {
        "200": { description: "Import summary", content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
        "422": { description: "validation_failed", content: problem },
      },
    },
  };
}

/** Register the bulk-import route + RBAC. */
export function registerImportRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  POLICIES["ImportBibliography"] = { schemes: [...APPLICATION_AUTH_SCHEMES], combinator: "one_of" };
  ROLE_PREDICATES["ImportBibliography"] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const r = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return WRITE_ROLES.some((x) => r.includes(x));
  };
  app.post("/problems/:problemId/bibliography/import", importWorks);
  injectOpenApi();
}
