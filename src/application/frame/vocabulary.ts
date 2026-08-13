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
import { eventCatalog } from "../events.js";
import {
  ANY_OPERATORS,
  ASSIGNMENT_STATUSES,
  BREAKTHROUGH_OPERATORS,
  CLAIM_QUALITY_TRANSITIONS,
  CLASSIFICATION_LABELS,
  DECOMPOSITION_RULES,
  GENERATIVE_OPERATORS,
  MBC_CONDITIONS,
  NQ_CODES,
  S_LAYERS,
  STRUCTURAL_OPERATORS,
} from "../../domain/frame-core.js";

/** Read every Drizzle pgEnum exported by the schema → { enumName: values }. */
export function liveEnums(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const value of Object.values(schema as Record<string, unknown>)) {
    const e = value as { enumName?: unknown; enumValues?: unknown };
    if (typeof e?.enumName === "string" && Array.isArray(e?.enumValues)) {
      out[e.enumName] = [...(e.enumValues as string[])];
    }
  }
  Object.assign(out, liveCodeFamilies());
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/** Runtime-enforced FRAME code families that intentionally live in jsonb/app
 * validators rather than Drizzle pgEnums. They must still be exposed through
 * the mechanized vocabulary endpoint so doc/schema mirrors cannot drift. */
export function liveCodeFamilies(): Record<string, string[]> {
  return {
    any_operator: [...ANY_OPERATORS],
    assignment_status: [...ASSIGNMENT_STATUSES],
    breakthrough_operator: [...BREAKTHROUGH_OPERATORS],
    classification_label: [...CLASSIFICATION_LABELS],
    decomposition_rule: [...DECOMPOSITION_RULES],
    generative_operator: [...GENERATIVE_OPERATORS],
    mbc_condition: [...MBC_CONDITIONS],
    nq_code: [...NQ_CODES],
    s_layer: [...S_LAYERS],
    structural_operator: [...STRUCTURAL_OPERATORS],
  };
}

const DOC_FILES = {
  vocabulary: "static/refs/human-readable/frame-vocabulary.md",
  method: "static/refs/human-readable/frame-method.md",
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
        + "the enforced schema enums and runtime FRAME code families; the prose is the canonical documentation verbatim. "
        + "Both are single-source, so this view cannot drift from what the API enforces.",
    },
    sourceOfTruth: {
      enums: "src/generated/db/schema.ts (live Drizzle pgEnums) + src/domain/frame-core.ts (runtime FRAME code families)",
      events: "src/application/events.ts (mechanized outbox event catalog; drift-guarded against enqueueEvent call sites)",
      vocabulary: DOC_FILES.vocabulary,
      method: DOC_FILES.method,
    },
    enums: liveEnums(),
    // The outbox/webhook event vocabulary — every event name this backend can
    // enqueue, derived from the same registry the emitters use and CI-checked
    // against the actual call sites (test/unit/event-catalog.test.ts).
    events: eventCatalog(),
    // The explicit claim transition relation T:(State, Event) → State′
    // (ADR-0003), read from the SAME constant the write path enforces
    // (claimTransitionErrors) so this view cannot drift from the law.
    transitions: {
      claim_quality_status: Object.fromEntries(
        Object.entries(CLAIM_QUALITY_TRANSITIONS).map(([from, to]) => [from, [...to]]),
      ),
      notes: [
        "Rows are FROM-status; values are the TO-statuses reachable while the claim stays on the active (non-SUP) phase.",
        "Moving to lifecyclePhase SUP (supersession) is always recordable EXCEPT from RFT, whose status is terminal: corrections are new claims (append-only semantics).",
        "Transitions additionally pass the state-legality, evidence (C2), and verification-record laws.",
      ],
    },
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
                required: ["frame", "sourceOfTruth", "enums", "events", "transitions", "documents"],
                properties: {
                  frame: { type: "object", additionalProperties: true },
                  sourceOfTruth: { type: "object", additionalProperties: true },
                  enums: {
                    type: "object",
                    additionalProperties: { type: "array", items: { type: "string" } },
                  },
                  events: {
                    type: "object",
                    description:
                      "Outbox/webhook event catalog: every event name this backend can enqueue → one-line description. Mechanized from the entity registry and drift-guarded against the emitter call sites.",
                    additionalProperties: { type: "string" },
                  },
                  transitions: {
                    type: "object",
                    description:
                      "Explicit claim transition relation (ADR-0003), read live from the enforced matrix.",
                    properties: {
                      claim_quality_status: {
                        type: "object",
                        additionalProperties: { type: "array", items: { type: "string" } },
                      },
                      notes: { type: "array", items: { type: "string" } },
                    },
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
  // Every input (pgEnums, ENTITIES, canonical docs, the transition matrix) is
  // frozen after module load, so build once at registration and pre-serialize —
  // this is a public, unauthenticated endpoint and was the cheapest DoS surface
  // in the service when it rebuilt ~50 KB of JSON per request.
  const body = JSON.stringify(buildFrameVocabulary());
  app.get("/frame/vocabulary", async (_req, reply) => reply.type("application/json").send(body));
  injectOpenApi();
}
