// SPECFORGE:GENERATED
// Source: data_model.entities + enumerations + composite_types
// Spec path: /data_model
// Generated Zod and TS types


import { z } from "zod";

export const FactKindEnum = z.enum(["given", "definitional", "constraint", "derived"] as const);
export type FactKind = z.infer<typeof FactKindEnum>;

export const SourceKindEnum = z.enum(["peer_reviewed_paper", "preprint", "textbook", "review_article", "numerical_simulation", "dataset", "web_resource", "personal_derivation", "other"] as const);
export type SourceKind = z.infer<typeof SourceKindEnum>;

export const SourceReliabilityEnum = z.enum(["authoritative", "standard", "indicative", "unvetted"] as const);
export type SourceReliability = z.infer<typeof SourceReliabilityEnum>;

export const ClaimKindEnum = z.enum(["empirical", "structural", "functional", "algebraic", "novelty", "existence", "impossibility", "conditional", "methodological"] as const);
export type ClaimKind = z.infer<typeof ClaimKindEnum>;

export const ConfidenceLevelEnum = z.enum(["high", "medium", "low"] as const);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelEnum>;

export const LifecycleStateEnum = z.enum(["proposed", "under_verification", "supported", "verified", "contested", "refuted", "superseded", "retracted", "quarantined", "stale", "archived"] as const);
export type LifecycleState = z.infer<typeof LifecycleStateEnum>;

export const QuestionPriorityEnum = z.enum(["blocking", "high", "medium", "low"] as const);
export type QuestionPriority = z.infer<typeof QuestionPriorityEnum>;

export const QuestionStatusEnum = z.enum(["open", "resolved", "deferred"] as const);
export type QuestionStatus = z.infer<typeof QuestionStatusEnum>;

export const VerificationForceEnum = z.enum(["sufficient", "necessary_only", "refuting", "inconclusive"] as const);
export type VerificationForce = z.infer<typeof VerificationForceEnum>;

export const VerificationOutcomeEnum = z.enum(["pass", "fail", "error", "timeout"] as const);
export type VerificationOutcome = z.infer<typeof VerificationOutcomeEnum>;

export const VerificationRecordSchema = z.object({
  force: VerificationForceEnum,
  outcome: VerificationOutcomeEnum,
});
export type VerificationRecord = z.infer<typeof VerificationRecordSchema>;

export const ProblemSchema = z.object({
  id: z.string().min(1),
  title: z.string().max(300),
  domain: z.string().max(300),
  target: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  version: z.coerce.number().int(),
});
export type Problem = z.infer<typeof ProblemSchema>;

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

export const FactSchema = z.object({
  id: z.string().min(1),
  problemId: z.string().min(1),
  kind: FactKindEnum,
  statement: z.string(),
  formalExpression: z.string().optional(),
  domainContext: z.string().max(300),
  sourceDescription: z.string().optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  version: z.coerce.number().int(),
});
export type Fact = z.infer<typeof FactSchema>;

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

export const ClaimSchema = z.object({
  id: z.string().min(1),
  problemId: z.string().min(1),
  statement: z.string(),
  formalExpression: z.string().optional(),
  domainContext: z.string().max(300),
  kind: ClaimKindEnum,
  confidence: ConfidenceLevelEnum,
  lifecycleState: LifecycleStateEnum,
  supersededById: z.string().min(1).optional(),
  verifications: VerificationRecordSchema.optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  version: z.coerce.number().int(),
});
export type Claim = z.infer<typeof ClaimSchema>;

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

// Input fields = Problem entity minus server-managed (id/createdAt/updatedAt/version).
export const CreateProblemCommandSchema = z.object({
  title: z.string().min(1).max(300),
  domain: z.string().min(1).max(300),
  target: z.string().min(1),
}).strict();
export type CreateProblemCommand = z.infer<typeof CreateProblemCommandSchema>;
export const CreateProblemResponseSchema = ProblemSchema.partial();
export type CreateProblemResponse = z.infer<typeof CreateProblemResponseSchema>;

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

// Input fields = Claim entity minus server-managed; lifecycleState defaults to
// "proposed" (the entry state of a freshly proposed claim).
export const ProposeClaimCommandSchema = z.object({
  problemId: z.string().min(1),
  statement: z.string().min(1),
  formalExpression: z.string().optional(),
  domainContext: z.string().min(1).max(300),
  kind: ClaimKindEnum,
  confidence: ConfidenceLevelEnum,
  lifecycleState: LifecycleStateEnum.default("proposed"),
}).strict();
export type ProposeClaimCommand = z.infer<typeof ProposeClaimCommandSchema>;
export const ProposeClaimResponseSchema = ClaimSchema.partial();
export type ProposeClaimResponse = z.infer<typeof ProposeClaimResponseSchema>;

export const SubmitClaimForVerificationCommandSchema = z.object({

});
export type SubmitClaimForVerificationCommand = z.infer<typeof SubmitClaimForVerificationCommandSchema>;
export const SubmitClaimForVerificationResponseSchema = ClaimSchema.partial();
export type SubmitClaimForVerificationResponse = z.infer<typeof SubmitClaimForVerificationResponseSchema>;

export const VerifyClaimCommandSchema = z.object({

});
export type VerifyClaimCommand = z.infer<typeof VerifyClaimCommandSchema>;
export const VerifyClaimResponseSchema = ClaimSchema.partial();
export type VerifyClaimResponse = z.infer<typeof VerifyClaimResponseSchema>;

export const ContestClaimCommandSchema = z.object({

});
export type ContestClaimCommand = z.infer<typeof ContestClaimCommandSchema>;
export const ContestClaimResponseSchema = ClaimSchema.partial();
export type ContestClaimResponse = z.infer<typeof ContestClaimResponseSchema>;

export const RefuteClaimCommandSchema = z.object({

});
export type RefuteClaimCommand = z.infer<typeof RefuteClaimCommandSchema>;
export const RefuteClaimResponseSchema = ClaimSchema.partial();
export type RefuteClaimResponse = z.infer<typeof RefuteClaimResponseSchema>;

export const SupersedeClaimCommandSchema = z.object({

});
export type SupersedeClaimCommand = z.infer<typeof SupersedeClaimCommandSchema>;
export const SupersedeClaimResponseSchema = ClaimSchema.partial();
export type SupersedeClaimResponse = z.infer<typeof SupersedeClaimResponseSchema>;

export const RetractClaimCommandSchema = z.object({

});
export type RetractClaimCommand = z.infer<typeof RetractClaimCommandSchema>;
export const RetractClaimResponseSchema = ClaimSchema.partial();
export type RetractClaimResponse = z.infer<typeof RetractClaimResponseSchema>;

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

export const GetProblemQuerySchema = z.object({
  id: z.string().min(1),
});
export type GetProblemQuery = z.infer<typeof GetProblemQuerySchema>;

export const GetClaimQuerySchema = z.object({
  id: z.string().min(1),
});
export type GetClaimQuery = z.infer<typeof GetClaimQuerySchema>;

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
// command/query schemas add create/get/list surface, derived from the entity
// fields exactly as the generator does for Claim, so the entities are
// addressable over HTTP. Server-managed fields (id/createdAt/updatedAt/version)
// are excluded from the create input.
// ─────────────────────────────────────────────────────────────────────────

export const CreateFactCommandSchema = z.object({
  problemId: z.string().min(1),
  kind: FactKindEnum,
  statement: z.string().min(1),
  formalExpression: z.string().optional(),
  domainContext: z.string().min(1).max(300),
  sourceDescription: z.string().optional(),
}).strict();
export type CreateFactCommand = z.infer<typeof CreateFactCommandSchema>;
export const CreateFactResponseSchema = FactSchema.partial();
export type CreateFactResponse = z.infer<typeof CreateFactResponseSchema>;

export const GetFactQuerySchema = z.object({ id: z.string().min(1) });
export type GetFactQuery = z.infer<typeof GetFactQuerySchema>;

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
