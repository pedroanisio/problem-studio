import type { FastifyReply, FastifyRequest } from "fastify";
import { ResolveQuestionCommandSchema, ResolveQuestionResponseSchema, type ResolveQuestionCommand } from "../../types.js";
import { runCommandPipeline } from "../../middleware/commandPipeline.js";
import { Errors } from "../../../application/errors/factories.js";
import { ensureMatch, readIfMatch, writeETag } from "../../middleware/concurrency.js";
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
    if (!question) throw Errors.notFound({ resource: "Question", id: questionId });

    // Optional optimistic concurrency, via the single shared implementation of
    // the If-Match grammar. The former inline parse used
    // `Number.isInteger(Number(raw))` as its guard, so a MALFORMED header
    // produced NaN, failed the guard, and fell through to the write unchecked —
    // the bypass readIfMatch exists to close (RFC 7232 §3.1 requires 412).
    ensureMatch(readIfMatch(req), question.version);

    const updated = await updateQuestion(questionId, question.version, {
      status: "resolved",
      updatedAt: new Date(),
      version: question.version + 1,
    });
    if (!updated) throw Errors.versionConflict("question '" + questionId + "' was modified concurrently");
    const row = serializeRow(updated as unknown as Record<string, unknown>);
    writeETag(reply, Number((row as Record<string, unknown>).version));
    return row;
  });
}
