import type { FastifyReply, FastifyRequest } from "fastify";
import { CreateStudioCommandSchema, CreateStudioResponseSchema, type CreateStudioCommand } from "../../types.js";
import { runCommandPipeline } from "../../middleware/commandPipeline.js";
import { Errors } from "../../../application/errors/factories.js";
import { randomUUID } from "node:crypto";
import { getProblemById, insertStudio } from "../../repos/index.js";

export async function handleCreateStudio(req: FastifyRequest, reply: FastifyReply) {
  return runCommandPipeline(req, reply, {
    commandName: "CreateStudio",
    commandSchema: CreateStudioCommandSchema,
    responseSchema: CreateStudioResponseSchema,
    successStatus: 201,
    shapeErrorMessage: "CreateStudio: handler return shape does not match declared successKind='entity'",
  }, async (cmd: CreateStudioCommand) => {
    const problem = await getProblemById(cmd.problemId);
    if (!problem) throw Errors.referenceNotFound({ field: "problemId", value: cmd.problemId, target: "problems" });
    if (!req.tenant!.isAdmin && problem.tenantId !== req.tenant!.tenantId) {
      throw Errors.forbidden("tenant cannot create a studio for another tenant's problem");
    }

    // Spec: Studio.createdAt / updatedAt are Timestamp, cardinality 1 (required)
    // and absent from the command schema — i.e. server-injected. Inject them here
    // so the created entity satisfies its declared shape and the response carries
    // the required temporal fields instead of silently omitting them.
    const result = {
      id: randomUUID(),
      tenantId: problem.tenantId,
      ...cmd,
      "createdAt": new Date(),
      "updatedAt": new Date(),
      version: 1,
    };

    // Persist the aggregate; a write failure surfaces as 500, not silent success.
    await insertStudio(result);
    return {
      ...(result as Record<string, unknown>),
      "createdAt": (result as Record<string, unknown>)["createdAt"] instanceof Date ? ((result as Record<string, unknown>)["createdAt"] as Date).toISOString() : (result as Record<string, unknown>)["createdAt"],
      "updatedAt": (result as Record<string, unknown>)["updatedAt"] instanceof Date ? ((result as Record<string, unknown>)["updatedAt"] as Date).toISOString() : (result as Record<string, unknown>)["updatedAt"],
    };
  });
}
