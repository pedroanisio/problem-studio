// hand-added: spec-extension Source create handler
// Generated-style command handler. Source has no `version` column.

import type { FastifyReply, FastifyRequest } from "fastify";
import { CreateSourceCommandSchema, CreateSourceResponseSchema, type CreateSourceCommand } from "../../types.js";
import { runCommandPipeline } from "../../middleware/commandPipeline.js";
import { Errors } from "../../../application/errors/factories.js";
import { randomUUID } from "node:crypto";
import { getProblemById, insertSource, serializeRow } from "../../repos/index.js";

export async function handleCreateSource(req: FastifyRequest, reply: FastifyReply) {
  return runCommandPipeline(req, reply, {
    commandName: "CreateSource",
    commandSchema: CreateSourceCommandSchema,
    responseSchema: CreateSourceResponseSchema,
    successStatus: 201,
    shapeErrorMessage: "CreateSource: handler return shape does not match Source",
  }, async (cmd: CreateSourceCommand) => {
    const problem = await getProblemById(cmd.problemId);
    if (!problem) throw Errors.referenceNotFound({ field: "problemId", value: cmd.problemId, target: "problems" });
    if (!req.tenant!.isAdmin && problem.tenantId !== req.tenant!.tenantId) {
      throw Errors.forbidden("tenant cannot create a source for another tenant's problem");
    }

    const result = { id: randomUUID(), tenantId: problem.tenantId, ...cmd, createdAt: new Date(), updatedAt: new Date() };
    await insertSource(result);
    return serializeRow(result as unknown as Record<string, unknown>);
  });
}
