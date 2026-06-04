// src/application extension zone.
// Generic CRUD handler factory for the new_model.sql domain. Unlike the
// legacy command handlers (which echo their input), these handlers PERSIST
// to Postgres via Drizzle and read back the stored row — real CRUD.
//
// Each handler reuses the exact production middleware chain the legacy
// handlers use, in the same order:
//   authenticate → rateLimit → attachTenant → idempotency → validate →
//   authorize → persist → (remember idempotent outcome)
//
// ARCHITECTURAL CONTRACT (PALS's LAW) — LLM OUTPUT IS UNVERIFIED BY DEFAULT.
// The request body is untrusted: it is parsed by the entity's Zod schema and
// rejected (422) on any mismatch before a row is written.

import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { getTableColumns } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";

import { db } from "../../generated/db.js";
import { DomainError } from "../../generated/errors.js";
import { authenticate } from "../../generated/middleware/auth.js";
import {
  failOnConflict,
  hashBody,
  previousOutcome,
  principalScope,
  readKey,
  rememberOutcome,
} from "../../generated/middleware/idempotency.js";
import { authorize } from "../../generated/middleware/rbac.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant } from "../../generated/middleware/tenant.js";
import { RUNTIME_CONFIG } from "../../generated/config.js";
import type { EntityDef } from "./entities.js";

const ANY = (x: unknown) => x as any;

/** Date → ISO 8601; everything else passes through (numeric stays string). */
function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

interface ColumnInfo {
  keys: Set<string>;
  hasCreatedAt: boolean;
  hasUpdatedAt: boolean;
  hasVersion: boolean;
}

function columnInfo(entity: EntityDef): ColumnInfo {
  const keys = new Set(Object.keys(getTableColumns(entity.table)));
  return {
    keys,
    hasCreatedAt: keys.has("createdAt"),
    hasUpdatedAt: keys.has("updatedAt"),
    hasVersion: keys.has("version"),
  };
}

/** Run the standard write-side preamble; returns idempotency bookkeeping. */
async function writePreamble(
  req: FastifyRequest,
  reply: FastifyReply,
  op: string,
): Promise<{ idem?: string; idemScope: string; bodyHash: string; replay?: unknown }> {
  await authenticate(req, ["bearerAuth"]);
  rateLimit(req, reply);
  attachTenant(req);
  const idem = readKey(req);
  const idemScope = principalScope(req);
  const bodyHash = idem ? hashBody(req.body) : "";
  if (idem) {
    const prev = await previousOutcome(req.tenant!.tenantId, idemScope, idem);
    if (prev) {
      failOnConflict(prev, bodyHash, "idempotency_conflict");
      reply.code(prev.status);
      return { idem, idemScope, bodyHash, replay: prev.body };
    }
  }
  authorize(req, op);
  return { idem, idemScope, bodyHash };
}

function readPreamble(req: FastifyRequest, reply: FastifyReply, op: string): Promise<void> {
  return authenticate(req, ["bearerAuth"]).then(() => {
    rateLimit(req, reply);
    attachTenant(req);
    authorize(req, op);
  });
}

export interface CrudHandlers {
  create: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  list: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  get: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  update: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  remove: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
}

export function makeCrudHandlers(entity: EntityDef): CrudHandlers {
  const cols = columnInfo(entity);
  const table = entity.table;
  const idCol = ANY(table).id;

  return {
    async create(req, reply) {
      const pre = await writePreamble(req, reply, `Create${entity.name}`);
      if (pre.replay !== undefined) return pre.replay;

      const parsed = entity.create.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new DomainError("validation_failed", parsed.error.message);
      }
      const now = new Date();
      const row: Record<string, unknown> = {
        id: randomUUID(),
        ...(parsed.data as Record<string, unknown>),
      };
      if (cols.hasCreatedAt && row.createdAt === undefined) row.createdAt = now;
      if (cols.hasUpdatedAt && row.updatedAt === undefined) row.updatedAt = now;
      if (cols.hasVersion && row.version === undefined) row.version = 1;

      const inserted = await ANY(db.insert(table)).values(row).returning();
      const payload = serializeRow(inserted[0]);
      reply.code(201);
      if (pre.idem) {
        await rememberOutcome(
          req.tenant!.tenantId,
          pre.idemScope,
          pre.idem,
          RUNTIME_CONFIG.idempotencyTtlS,
          payload,
          201,
          pre.bodyHash,
        );
      }
      return payload;
    },

    async list(req, reply) {
      await readPreamble(req, reply, `List${entity.name}`);
      const q = (req.query ?? {}) as Record<string, unknown>;
      const limit = Math.min(Math.max(Number(q.limit ?? 50) || 50, 1), 200);
      const offset = Math.max(Number(q.offset ?? 0) || 0, 0);
      const rows = await ANY(db.select().from(table)).limit(limit).offset(offset);
      const items = (rows as Record<string, unknown>[]).map(serializeRow);
      reply.code(200);
      return { items, nextCursor: items.length === limit ? String(offset + limit) : null };
    },

    async get(req, reply) {
      await readPreamble(req, reply, `Get${entity.name}`);
      const id = (req.params as { id: string }).id;
      const rows = await ANY(db.select().from(table)).where(eq(idCol, id)).limit(1);
      if (!rows.length) throw new DomainError("not_found", `${entity.name} not found`);
      reply.code(200);
      return serializeRow(rows[0]);
    },

    async update(req, reply) {
      const pre = await writePreamble(req, reply, `Update${entity.name}`);
      if (pre.replay !== undefined) return pre.replay;

      const id = (req.params as { id: string }).id;
      const parsed = entity.update.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new DomainError("validation_failed", parsed.error.message);
      }
      const patch: Record<string, unknown> = { ...(parsed.data as Record<string, unknown>) };
      delete patch.id; // identity is immutable (Rule 24)
      if (cols.hasUpdatedAt) patch.updatedAt = new Date();
      if (cols.hasVersion) patch.version = sql`${ANY(table).version} + 1`;

      const updated = await ANY(db.update(table)).set(patch).where(eq(idCol, id)).returning();
      if (!updated.length) throw new DomainError("not_found", `${entity.name} not found`);
      const payload = serializeRow(updated[0]);
      reply.code(200);
      if (pre.idem) {
        await rememberOutcome(
          req.tenant!.tenantId,
          pre.idemScope,
          pre.idem,
          RUNTIME_CONFIG.idempotencyTtlS,
          payload,
          200,
          pre.bodyHash,
        );
      }
      return payload;
    },

    async remove(req, reply) {
      const pre = await writePreamble(req, reply, `Delete${entity.name}`);
      if (pre.replay !== undefined) return pre.replay;

      const id = (req.params as { id: string }).id;
      const deleted = await ANY(db.delete(table)).where(eq(idCol, id)).returning();
      if (!deleted.length) throw new DomainError("not_found", `${entity.name} not found`);
      if (pre.idem) {
        await rememberOutcome(
          req.tenant!.tenantId,
          pre.idemScope,
          pre.idem,
          RUNTIME_CONFIG.idempotencyTtlS,
          null,
          204,
          pre.bodyHash,
        );
      }
      reply.code(204).send();
      return reply;
    },
  };
}
