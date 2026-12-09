import { z } from "zod";

export const SourceKindEnum = z.enum(["peer_reviewed_paper", "preprint", "textbook", "review_article", "numerical_simulation", "dataset", "web_resource", "personal_derivation", "other"] as const);
export type SourceKind = z.infer<typeof SourceKindEnum>;

export const SourceReliabilityEnum = z.enum(["authoritative", "standard", "indicative", "unvetted"] as const);
export type SourceReliability = z.infer<typeof SourceReliabilityEnum>;

export const QuestionPriorityEnum = z.enum(["blocking", "high", "medium", "low"] as const);
export type QuestionPriority = z.infer<typeof QuestionPriorityEnum>;

export const QuestionStatusEnum = z.enum(["open", "resolved", "deferred"] as const);
export type QuestionStatus = z.infer<typeof QuestionStatusEnum>;

export const ProblemFragmentSchema = z.object({
  problemId: z.string().min(1),
  content: z.string(),
  ordering: z.coerce.number().int(),
  createdAt: z.string().datetime({ offset: true }),
});
export type ProblemFragment = z.infer<typeof ProblemFragmentSchema>;

export const StudioSchema = z.object({
  id: z.string().min(1),
  problemId: z.string().min(1),
  name: z.string().max(300),
  goal: z.string(),
  strategy: z.string().max(300).optional(),
  defaultModel: z.string().max(300).optional(),
  defaultBudget: z.coerce.number().int().optional(),
  status: z.string().max(300),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  version: z.coerce.number().int(),
});
export type Studio = z.infer<typeof StudioSchema>;

export const SessionSchema = z.object({
  studioId: z.string().min(1),
  fragmentId: z.string().min(1).optional(),
  sessionFile: z.string().max(300),
  finalAnswer: z.string().optional(),
  expectedAnswer: z.string().optional(),
  notes: z.string().optional(),
  toolClasses: z.string().max(300).optional(),
  createdAt: z.string().datetime({ offset: true }),
});
export type Session = z.infer<typeof SessionSchema>;

export const SourceSchema = z.object({
  id: z.string().min(1),
  problemId: z.string().min(1),
  kind: SourceKindEnum,
  citation: z.string(),
  identifier: z.string().max(300).optional(),
  reliability: SourceReliabilityEnum,
  note: z.string().optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type Source = z.infer<typeof SourceSchema>;

export const QuestionSchema = z.object({
  id: z.string().min(1),
  problemId: z.string().min(1),
  question: z.string(),
  priority: QuestionPriorityEnum,
  status: QuestionStatusEnum,
  suggestedApproach: z.string().optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  version: z.coerce.number().int(),
});
export type Question = z.infer<typeof QuestionSchema>;

// Input fields = Studio entity minus server-managed; `status` defaults to "active".
export const CreateStudioCommandSchema = z.object({
  problemId: z.string().min(1),
  name: z.string().min(1).max(300),
  goal: z.string().min(1),
  strategy: z.string().max(300).optional(),
  defaultModel: z.string().max(300).optional(),
  defaultBudget: z.coerce.number().int().optional(),
  status: z.string().max(300).default("active"),
}).strict();
export type CreateStudioCommand = z.infer<typeof CreateStudioCommandSchema>;
export const CreateStudioResponseSchema = StudioSchema.partial();
export type CreateStudioResponse = z.infer<typeof CreateStudioResponseSchema>;

export const CommitSessionCommandSchema = z.object({
  studioId: z.string().min(1),
  sessionFile: z.string().max(300),
});
export type CommitSessionCommand = z.infer<typeof CommitSessionCommandSchema>;
export const CommitSessionResponseSchema = z.object({ studioId: z.string().min(1) }).strict();
export type CommitSessionResponse = z.infer<typeof CommitSessionResponseSchema>;

// Input fields = Question entity minus server-managed; status defaults to "open".
export const AskQuestionCommandSchema = z.object({
  problemId: z.string().min(1),
  question: z.string().min(1),
  priority: QuestionPriorityEnum,
  status: QuestionStatusEnum.default("open"),
  suggestedApproach: z.string().optional(),
}).strict();
export type AskQuestionCommand = z.infer<typeof AskQuestionCommandSchema>;
export const AskQuestionResponseSchema = QuestionSchema.partial();
export type AskQuestionResponse = z.infer<typeof AskQuestionResponseSchema>;

export const ResolveQuestionCommandSchema = z.object({
  questionId: z.string().min(1),
});
export type ResolveQuestionCommand = z.infer<typeof ResolveQuestionCommandSchema>;
export const ResolveQuestionResponseSchema = QuestionSchema.partial();
export type ResolveQuestionResponse = z.infer<typeof ResolveQuestionResponseSchema>;

export const ListClaimsForProblemQuerySchema = z.object({
  problemId: z.string().min(1),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type ListClaimsForProblemQuery = z.infer<typeof ListClaimsForProblemQuerySchema>;

export const ListStudiosForProblemQuerySchema = z.object({
  problemId: z.string().min(1),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type ListStudiosForProblemQuery = z.infer<typeof ListStudiosForProblemQuerySchema>;

// ─────────────────────────────────────────────────────────────────────────
// SPEC EXTENSION: Fact and Source HTTP operations.
// The spec defines Fact and Source as first-class entities (data_model.entities)
// with a problemId foreign key, but declares no operations for them. These
// command/query schemas add the nested Fact list and the Source create/get/list
// surface. Fact create/get moved to the frame_core CRUD layer
// (src/application/crud), whose Zod schemas live in entities.ts. Server-managed
// fields (id/createdAt/updatedAt/version) are excluded from the create input.
// ─────────────────────────────────────────────────────────────────────────

export const ListFactsForProblemQuerySchema = z.object({
  problemId: z.string().min(1),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type ListFactsForProblemQuery = z.infer<typeof ListFactsForProblemQuerySchema>;

export const CreateSourceCommandSchema = z.object({
  problemId: z.string().min(1),
  kind: SourceKindEnum,
  citation: z.string().min(1),
  identifier: z.string().max(300).optional(),
  reliability: SourceReliabilityEnum,
  note: z.string().optional(),
}).strict();
export type CreateSourceCommand = z.infer<typeof CreateSourceCommandSchema>;
export const CreateSourceResponseSchema = SourceSchema.partial();
export type CreateSourceResponse = z.infer<typeof CreateSourceResponseSchema>;

export const GetSourceQuerySchema = z.object({ id: z.string().min(1) });
export type GetSourceQuery = z.infer<typeof GetSourceQuerySchema>;

export const ListSourcesForProblemQuerySchema = z.object({
  problemId: z.string().min(1),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type ListSourcesForProblemQuery = z.infer<typeof ListSourcesForProblemQuerySchema>;
