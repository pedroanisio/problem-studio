// SPECFORGE:GENERATED
// Source: data_model.entities
// Spec path: /data_model/entities
// Drizzle schema


import { bigint, boolean, date, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const problems = pgTable("problems", {
  title: text("title").notNull(),
  domain: text("domain").notNull(),
  target: text("target").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
  version: integer("version").notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const problemFragments = pgTable("problem_fragments", {
  problemId: text("problemId").notNull(),
  content: text("content").notNull(),
  ordering: integer("ordering").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const studios = pgTable("studios", {
  problemId: text("problemId").notNull(),
  name: text("name").notNull(),
  goal: text("goal").notNull(),
  strategy: text("strategy"),
  defaultModel: text("defaultModel"),
  defaultBudget: integer("defaultBudget"),
  status: text("status").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
  version: integer("version").notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const sessions = pgTable("sessions", {
  studioId: text("studioId").notNull(),
  fragmentId: text("fragmentId"),
  sessionFile: text("sessionFile").notNull(),
  finalAnswer: text("finalAnswer"),
  expectedAnswer: text("expectedAnswer"),
  notes: text("notes"),
  toolClasses: jsonb("toolClasses"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const facts = pgTable("facts", {
  problemId: text("problemId").notNull(),
  kind: text("kind").notNull(),
  statement: text("statement").notNull(),
  formalExpression: text("formalExpression"),
  domainContext: text("domainContext").notNull(),
  sourceDescription: text("sourceDescription"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
  version: integer("version").notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const sources = pgTable("sources", {
  problemId: text("problemId").notNull(),
  kind: text("kind").notNull(),
  citation: text("citation").notNull(),
  identifier: text("identifier"),
  reliability: text("reliability").notNull(),
  note: text("note"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const claims = pgTable("claims", {
  problemId: text("problemId").notNull(),
  statement: text("statement").notNull(),
  formalExpression: text("formalExpression"),
  domainContext: text("domainContext").notNull(),
  kind: text("kind").notNull(),
  confidence: text("confidence").notNull(),
  lifecycleState: text("lifecycleState").notNull(),
  supersededById: text("supersededById"),
  verifications: jsonb("verifications"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
  version: integer("version").notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const questions = pgTable("questions", {
  problemId: text("problemId").notNull(),
  question: text("question").notNull(),
  priority: text("priority").notNull(),
  status: text("status").notNull(),
  suggestedApproach: text("suggestedApproach"),
  createdAt: timestamp("createdAt", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).notNull(),
  version: integer("version").notNull(),
}, (t): Record<string, ReturnType<typeof index> | ReturnType<typeof uniqueIndex> | ReturnType<typeof foreignKey> | ReturnType<typeof primaryKey>> => ({
}));

export const idempotencyKeys = pgTable("idempotency_keys", {
  tenant_id: text("tenant_id").notNull(),
  principal_scope: text("principal_scope").notNull(),
  key: text("key").notNull(),
  status: integer("status").notNull(),
  body: jsonb("body").notNull(),
  bodyHash: text("body_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.tenant_id, t.principal_scope, t.key] }),
}));
