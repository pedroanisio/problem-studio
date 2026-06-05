// HUMAN-OWNED (src/application extension zone).
//
// GET /frame/vocabulary — the FRAME ubiquitous language + rules, MECHANIZED so
// it cannot drift from what the system actually enforces:
//
//   • Every code taxonomy is read at request time from the LIVE Drizzle pgEnums
//     (src/generated/db/schema.ts) — the *same* definitions the API validates
//     against. Add/rename/remove an enum value and this endpoint reflects it
//     immediately; there is no hand-maintained copy to forget to update.
//   • The prose (term meanings + the FRAME rules/invariants C1–C7, the
//     Verification Law, the gate protocol) is served verbatim from the canonical
//     single-source documents (frame-vocabulary.md, frame-method.md). One source,
//     no transcription.
//   • A drift-guard test (test/routes/frame-vocabulary.test.ts) asserts every
//     enforced FRAME code is documented — so an undocumented enum value fails CI
//     rather than silently shipping.
//
// Public (no auth): reference data an agent fetches to self-orient before it
// writes anything.

import fs from "node:fs";
import path from "node:path";

import type { FastifyInstance } from "fastify";

import { openapi } from "../../generated/openapi.js";
import * as schema from "../../generated/db/schema.js";

/** Read every Drizzle pgEnum exported by the schema → { enumName: values }. */
export function liveEnums(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const value of Object.values(schema as Record<string, unknown>)) {
    const e = value as { enumName?: unknown; enumValues?: unknown };
    if (typeof e?.enumName === "string" && Array.isArray(e?.enumValues)) {
      out[e.enumName] = [...(e.enumValues as string[])];
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

const DOC_FILES = {
  vocabulary: "static/refs/frame-vocabulary.md",
  method: "static/refs/frame-method.md",
} as const;

/** Read a canonical doc relative to the app root (repo root in dev; /app in the
 *  image, where the Dockerfile copies static/refs). Returns null if unavailable. */
function readDoc(rel: string): string | null {
  for (const candidate of [path.resolve(process.cwd(), rel), path.resolve(process.cwd(), "..", rel)]) {
    try {
      return fs.readFileSync(candidate, "utf8");
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

// The canonical docs do not change at runtime — read once at module load.
const DOCUMENTS = {
  vocabulary: readDoc(DOC_FILES.vocabulary),
  method: readDoc(DOC_FILES.method),
} as const;

export function buildFrameVocabulary() {
  return {
    frame: {
      name: "FRAME",
      summary:
        "FRAME ubiquitous language and rules. Code taxonomies are read live from "
        + "the enforced schema enums; the prose is the canonical documentation verbatim. "
        + "Both are single-source, so this view cannot drift from what the API enforces.",
    },
    sourceOfTruth: {
      enums: "src/generated/db/schema.ts (live Drizzle pgEnums, read at request time)",
      vocabulary: DOC_FILES.vocabulary,
      method: DOC_FILES.method,
    },
    enums: liveEnums(),
    documents: DOCUMENTS,
  };
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  paths["/frame/vocabulary"] = {
    get: {
      operationId: "GetFrameVocabulary",
      summary: "FRAME ubiquitous language + rules (mechanized: live enums + canonical docs)",
      description:
        "Reference contract for agents. `enums` are read live from the enforced "
        + "schema; `documents` are the canonical FRAME vocabulary and method docs verbatim.",
      tags: ["frame_core"],
      responses: {
        "200": {
          description: "FRAME vocabulary and rules",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["frame", "sourceOfTruth", "enums", "documents"],
                properties: {
                  frame: { type: "object", additionalProperties: true },
                  sourceOfTruth: { type: "object", additionalProperties: true },
                  enums: {
                    type: "object",
                    additionalProperties: { type: "array", items: { type: "string" } },
                  },
                  documents: {
                    type: "object",
                    properties: {
                      vocabulary: { type: ["string", "null"] },
                      method: { type: ["string", "null"] },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

/** Register GET /frame/vocabulary (public — no auth). */
export function registerVocabularyRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  app.get("/frame/vocabulary", async () => buildFrameVocabulary());
  injectOpenApi();
}
