// ADR-0005 — the source-locator contract, defined ONCE. The zod schema is the
// single source of truth: the CRUD write path (entities.ts) validates against
// it, the resolver derives its TypeScript type from it, and the resolve route
// re-parses persisted JSONB through it before trusting a stored value.
import { z } from "zod";

export const sourceLocatorSchema = z.discriminatedUnion("system", [
  z
    .object({
      system: z.literal("doc-ray"),
      documentId: z.string().min(1),
      ordinalStart: z.number().int().min(0),
      ordinalEnd: z.number().int().min(0),
      charStart: z.number().int().min(0).optional(),
      charEnd: z.number().int().min(0).optional(),
    })
    .refine((l) => l.ordinalEnd >= l.ordinalStart, {
      message: "ordinalEnd must be >= ordinalStart",
      path: ["ordinalEnd"],
    }),
  z.object({
    system: z.literal("scrapper"),
    captureId: z.string().min(1),
    url: z.string().url().optional(),
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/, "must be a lowercase sha256 hex digest")
      .optional(),
  }),
]);

export type SourceLocator = z.infer<typeof sourceLocatorSchema>;
