import type { FastifyReply, FastifyRequest } from "fastify";
import { ResolveQuestionCommandSchema, ResolveQuestionResponseSchema, type ResolveQuestionCommand } from "../../types.js";
import { runCommandPipeline } from "../../middleware/commandPipeline.js";
import { Errors } from "../../../application/errors/factories.js";
import { getQuestionById, updateQuestion, serializeRow } from "../../repos/index.js";

export async function handleResolveQuestion(req: FastifyRequest, reply: FastifyReply) {
  return runCommandPipeline(req, reply, {
    commandName: "ResolveQuestion",
    commandSchema: ResolveQuestionCommandSchema,
    responseSchema: ResolveQuestionResponseSchema,
    successStatus: 200,
    shapeErrorMessage: "ResolveQuestion: handler return shape does not match declared successKind='entity'",
    pathBodyIdMustMatch: true,
  }, async (cmd: ResolveQuestionCommand) => {
    // Spec effect: modify Question -> status "resolved" (op: modify).
    const questionId = (cmd as Record<string, unknown>)["questionId"] as string;
    const question = await getQuestionById(questionId);
    if (!question) throw Errors.notFound("Question '" + questionId + "' not found");

    // Optional optimistic concurrency: an If-Match header pins the expected version.
    const __ifMatch = req.headers["if-match"];
    if (typeof __ifMatch === "string" && __ifMatch.length > 0) {
      const expected = Number(__ifMatch.replace(/^W\//, "").replace(/"/g, "").trim());
      if (Number.isInteger(expected) && expected !== question.version) {
        throw Errors.versionConflict("If-Match version " + expected + " does not match current version " + question.version);
      }
    }

    const updated = await updateQuestion(questionId, question.version, {
      status: "resolved",
      updatedAt: new Date(),
      version: question.version + 1,
    });
    if (!updated) throw Errors.versionConflict("question '" + questionId + "' was modified concurrently");
    return serializeRow(updated as unknown as Record<string, unknown>);
  });
}
