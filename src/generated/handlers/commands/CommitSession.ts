import type { FastifyReply, FastifyRequest } from "fastify";
import { CommitSessionCommandSchema, CommitSessionResponseSchema, type CommitSessionCommand } from "../../types.js";
import { runCommandPipeline } from "../../middleware/commandPipeline.js";
import { Errors } from "../../../application/errors/factories.js";
import { enqueueEvent } from "../../outbox.js";
import { randomUUID } from "node:crypto";
import { getStudioById, insertSession } from "../../repos/index.js";

export async function handleCommitSession(req: FastifyRequest, reply: FastifyReply) {
  return runCommandPipeline(req, reply, {
    commandName: "CommitSession",
    commandSchema: CommitSessionCommandSchema,
    responseSchema: CommitSessionResponseSchema,
    successStatus: 201,
    shapeErrorMessage: "CommitSession: handler return shape does not match declared successKind='id_only'",
    pathBodyIdMustMatch: true,
  }, async (cmd: CommitSessionCommand) => {
    // Append a Session to the target Studio (spec effect: append member Session).
    const studioId = (cmd as Record<string, unknown>)["studioId"] as string;
    const studio = await getStudioById(studioId);
    if (!studio) throw Errors.referenceNotFound({ field: "studioId", value: studioId, target: "studios" });
    if (!req.tenant!.isAdmin && studio.tenantId !== req.tenant!.tenantId) {
      throw Errors.forbidden("tenant cannot commit a session for another tenant's studio");
    }

    const session = {
      id: randomUUID(),
      tenantId: studio.tenantId,
      studioId,
      sessionFile: (cmd as Record<string, unknown>)["sessionFile"] as string,
      createdAt: new Date(),
    };
    await insertSession(session);
    await enqueueEvent("SessionCommitted", session as unknown as Record<string, unknown>, req.tenant?.tenantId ?? null);

    // Spec success_result kind=id_only; the response schema is the strict { studioId } envelope.
    return { studioId };
  });
}
