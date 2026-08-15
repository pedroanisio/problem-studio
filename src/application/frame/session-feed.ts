// Session-scoped event feed — ADR-0023 (S8).
//
// The outbox pushes to external URLs (webhook subscriptions). Nothing lets an
// AGENT ask "what happened to the claims I accepted?". Without that, a session
// either re-reads the entire slate on a timer or keeps working from dispositions
// that quietly stopped being true — which is the continuity-of-assumption
// FRAME-VISION exists to prevent, arriving by a different road.
//
// Two rules shaped this:
//   • ONE event spine. This reads the existing `events_outbox`. A second spine
//     would drift from the first, and the divergence would be invisible until an
//     event appeared in one and not the other.
//   • Scoped to what this session DISPOSED. The value is a short list an agent
//     can act on. An unfiltered firehose is the slate re-read it replaces.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, asc, eq, gt, or } from "drizzle-orm";
import { z } from "zod";

import { currentDb } from "../../generated/db.js";
import { eventsOutbox, frameSessions, sessionAssessments } from "../../generated/db/schema.js";
import { withRequestTenant, enforceTenant } from "../../generated/middleware/tenant.js";
import { openapi } from "../../generated/openapi.js";
import { Errors } from "../errors/factories.js";
import { validationErrorFromZod } from "../errors/validation.js";
import { ANY, READ_ROLES, registerPolicies, routePreamble } from "../route-helpers.js";
import { toDate } from "../../domain/time.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const querySchema = z
  .object({
    after: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(),
  })
  .strict();

/**
 * Which claims does this event touch?
 *
 * Payloads are the serialized rows the CRUD layer emits, so the key that holds a
 * claim id depends on the entity. `id` is the claim ONLY on `Claim*` events —
 * on `EvidenceCreated` it is the evidence id, and treating it as a claim would
 * scope the feed to the wrong rows entirely.
 */
export function claimIdsInEvent(eventName: string, payload: unknown): string[] {
  if (payload == null || typeof payload !== "object") return [];
  const row = payload as Record<string, unknown>;
  const ids = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && value.length > 0) ids.add(value);
  };

  if (/^Claim(Created|Updated|Deleted|Demoted)$/.test(eventName)) add(row.id);
  // ADR-0023: a lease on a CLAIM is news for a session watching that claim —
  // "somebody just started work on your premise" is exactly what this feed is
  // for. `subjectId` only names a claim when subjectType says so.
  if (/^Lease(Acquired|Released)$/.test(eventName) && row.subjectType === "claim") add(row.subjectId);
  add(row.claimId);
  add(row.fromClaimId);
  add(row.toClaimId);
  add(row.citingClaimId);
  for (const key of ["claimIds", "members", "demotedClaimIds"]) {
    const value = row[key];
    if (Array.isArray(value)) for (const entry of value) add(entry);
  }
  return [...ids];
}

async function getFeed(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await routePreamble(req, reply, "GetFrameSessionFeed");
  const sessionId = (req.params as { id: string }).id;
  const parsedQuery = querySchema.safeParse(req.query ?? {});
  if (!parsedQuery.success) throw validationErrorFromZod(parsedQuery.error);
  const limit = parsedQuery.data.limit ?? DEFAULT_LIMIT;

  return withRequestTenant(req, async () => {
    const db = ANY(currentDb());
    const sessionRows = await db.select().from(frameSessions).where(eq(frameSessions.id, sessionId)).limit(1);
    if (!sessionRows.length) throw Errors.notFound({ resource: "FrameSession", id: sessionId });
    const session = sessionRows[0] as Record<string, unknown>;
    enforceTenant(String(session.tenantId), req.tenant as NonNullable<typeof req.tenant>);

    // What this session has taken a position on. A session that has disposed
    // nothing is watching nothing — it gets an empty feed, not the firehose.
    const assessmentRows = (await db
      .select({ claimId: sessionAssessments.claimId })
      .from(sessionAssessments)
      .where(eq(sessionAssessments.frameSessionId, sessionId))) as Array<{ claimId: string }>;
    const watched = new Set(assessmentRows.map((row) => String(row.claimId)));
    if (watched.size === 0) {
      reply.code(200);
      return { frameSessionId: sessionId, events: [], cursor: null, watchedClaims: 0 };
    }

    // Keyset cursor on (createdAt, id): two events can share a millisecond, and
    // a timestamp-only cursor would silently drop the second one.
    let anchor: { createdAt: Date; id: string } | null = null;
    if (parsedQuery.data.after) {
      const anchorRows = await db
        .select({ id: eventsOutbox.id, createdAt: eventsOutbox.createdAt })
        .from(eventsOutbox)
        .where(eq(eventsOutbox.id, parsedQuery.data.after))
        .limit(1);
      if (!anchorRows.length) {
        throw Errors.validationFailed("unknown cursor — pass a cursor this feed returned", [
          { path: "/after", value: parsedQuery.data.after, rule: "unknown-cursor" },
        ]);
      }
      const row = anchorRows[0] as { id: string; createdAt: unknown };
      anchor = { id: String(row.id), createdAt: toDate(row.createdAt) };
    }

    const tenantId = req.tenant!.tenantId;
    const predicates = [eq(eventsOutbox.tenantId, tenantId)];
    if (anchor) {
      predicates.push(
        ANY(
          or(
            gt(eventsOutbox.createdAt, anchor.createdAt),
            and(eq(eventsOutbox.createdAt, anchor.createdAt), gt(eventsOutbox.id, anchor.id)),
          ),
        ),
      );
    }

    const rows = (await db
      .select()
      .from(eventsOutbox)
      .where(and(...predicates))
      .orderBy(asc(eventsOutbox.createdAt), asc(eventsOutbox.id))) as Array<Record<string, unknown>>;

    const events: Array<Record<string, unknown>> = [];
    for (const row of rows) {
      const eventName = String(row.eventName);
      const touched = claimIdsInEvent(eventName, row.payload).filter((id) => watched.has(id));
      if (touched.length === 0) continue;
      events.push({
        id: String(row.id),
        eventName,
        occurredAt: toDate(row.createdAt).toISOString(),
        claimIds: touched,
      });
      if (events.length >= limit) break;
    }

    reply.code(200);
    return {
      frameSessionId: sessionId,
      events,
      // The cursor advances only when something was returned; polling an empty
      // feed must not skip past events that arrive in the same millisecond.
      cursor: events.length ? String(events[events.length - 1].id) : (parsedQuery.data.after ?? null),
      watchedClaims: watched.size,
      hasMore: events.length >= limit,
    };
  });
}

function injectOpenApi(): void {
  const paths = (openapi as { paths: Record<string, unknown> }).paths;
  const components = (openapi as { components: { schemas: Record<string, unknown> } }).components.schemas;

  components["FrameSessionFeed"] = {
    type: "object",
    required: ["frameSessionId", "events", "cursor", "watchedClaims"],
    properties: {
      frameSessionId: { type: "string" },
      watchedClaims: {
        type: "integer",
        description: "How many claims this session has disposed. Zero means an empty feed BY DESIGN, not a fault.",
      },
      cursor: {
        type: ["string", "null"],
        description: "Pass back as `after` to poll. Advances only when events were returned.",
      },
      hasMore: { type: "boolean" },
      events: {
        type: "array",
        items: {
          type: "object",
          required: ["id", "eventName", "occurredAt", "claimIds"],
          properties: {
            id: { type: "string" },
            eventName: { type: "string" },
            occurredAt: { type: "string", format: "date-time" },
            claimIds: {
              type: "array",
              items: { type: "string" },
              description: "The disposed claims this event touched — act without a second lookup.",
            },
          },
        },
      },
    },
  };

  paths["/frame-sessions/{id}/feed"] = {
    get: {
      operationId: "GetFrameSessionFeed",
      summary: "What happened to the claims this session disposed",
      description:
        "A pull feed over the EXISTING outbox, scoped to the claims this session has disposed "
        + "(accepted or contested). It answers the one question the slate cannot answer cheaply: "
        + "'did anything I am relying on change?' — so an agent can refresh without re-reading a "
        + "whole slate. A session that has disposed nothing watches nothing and gets an empty feed. "
        + "Poll with `after=<cursor>`; the cursor is a keyset on (occurredAt, id), so two events in "
        + "the same millisecond cannot be skipped. Reading is free of side effects.",
      tags: ["FrameSession"],
      parameters: [
        { name: "id", in: "path", required: true, schema: { type: "string" } },
        { name: "after", in: "query", required: false, schema: { type: "string" }, description: "A cursor this feed returned." },
        { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT } },
      ],
      responses: {
        "200": {
          description: "The session's feed",
          content: { "application/json": { schema: { $ref: "#/components/schemas/FrameSessionFeed" } } },
        },
        "404": { description: "Unknown frame session" },
        "422": { description: "validation_failed (including an unknown cursor)" },
      },
    },
  };
}

export function registerSessionFeedRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  registerPolicies("GetFrameSessionFeed", READ_ROLES);
  app.get("/frame-sessions/:id/feed", getFeed);
  injectOpenApi();
}
