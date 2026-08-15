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

import { LAW_IDS, LAW_REGISTRY, lawCoverage } from "../../domain/laws.js";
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
  paths["/frame/laws"] = {
    get: {
      operationId: "GetFrameLaws",
      summary: "Every epistemic law this API enforces, and what checks it",
      description:
        "ADR-0024. The enforced law set, served from the SAME registry the gates are typed against — "
        + "`ErrorExtra.law` is `LawId`, so a law emitted by a gate but absent here is a build failure. "
        + "A refusal names a law in its `law` field; this is where that name resolves. "
        + "Each entry states whether anything DETECTS a violation written around the gate (`detector`) and "
        + "whether a database constraint holds it independently of the application (`backstop`). Today every "
        + "answer is negative, and `coverage` says so at the top level: a view that omitted those fields would "
        + "imply a coverage the system does not have, and 'no divergence found' over an unchecked law is the "
        + "same lie in a nicer format. Public and unauthenticated, like the vocabulary — resolving the name of "
        + "a refusal must not itself need a credential.",
      tags: ["FRAME"],
      responses: {
        "200": {
          description: "The enforced law set, with coverage",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["laws", "coverage"],
                properties: {
                  laws: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["id", "title", "source", "rules", "enforcedBy", "detector", "backstop", "metric"],
                      properties: {
                        id: { type: "string", description: "The value a refusal carries in its `law` field." },
                        title: { type: "string" },
                        source: { type: "string", description: "The ADR or vision section that introduced it." },
                        rules: {
                          type: "array",
                          items: { type: "string" },
                          description: "The `violations[].rule` values a refusal under this law can carry — what an agent branches on.",
                        },
                        enforcedBy: { type: "string", description: "The gate(s) that enforce it on the write path." },
                        detector: {
                          type: ["string", "null"],
                          description: "The conformance check that detects a violation written AROUND the gate. Null means nothing does.",
                        },
                        backstop: {
                          type: "boolean",
                          description: "Whether a database constraint holds this law independently of the application.",
                        },
                        metric: { type: "string", description: "Prometheus label value used by frame_law_refusals_total." },
                      },
                    },
                  },
                  coverage: {
                    type: "object",
                    required: ["total", "withDetector", "withBackstop", "fullBackstops", "undetected", "unbacked"],
                    description: "Stated rather than implied, so 'not checked' is never mistaken for 'clean'.",
                    properties: {
                      total: { type: "integer" },
                      withDetector: { type: "integer" },
                      withBackstop: { type: "integer" },
                      // ADR-0034: served since ADR-0024 and declared by nobody, so
                      // a schema-faithful consumer dropped exactly the two numbers
                      // that say how thin the coverage is. `withBackstop: 3` alone
                      // reads as more than exists — `fullBackstops` is the honest
                      // count and `unbacked` names the laws no constraint holds.
                      fullBackstops: {
                        type: "integer",
                        description: "Laws whose database constraint holds the WHOLE rule, not part of it.",
                      },
                      undetected: { type: "array", items: { type: "string" } },
                      unbacked: {
                        type: "array",
                        items: { type: "string" },
                        description: "Laws with no database backstop at all — the application gate is the only thing holding them.",
                      },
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

/**
 * ADR-0024: the enforced law set, served from the SAME registry the gates are
 * typed against — so it cannot drift from what the API actually refuses.
 *
 * `detector` and `backstop` are reported honestly, and the honest answer moved
 * once already. At ADR-0024 every law read "no detector, no backstop". A4 gave
 * six laws a detector, and writing A3's migration turned up THREE database
 * constraints that had been there all along — so the original `backstop: false`
 * was itself a false statement about the system, in the direction of claiming a
 * gap that was partly closed.
 *
 * Hence `backstop` names its constraint and states what it does NOT hold, and
 * `coverage` publishes `fullBackstops` beside `withBackstop`: three laws have a
 * constraint and not one of them is held completely, so the bare count would
 * read as more coverage than exists. A view that omitted any of this would
 * imply a coverage the system does not have, and "no divergence found" over an
 * unchecked law is the same lie this project exists to remove.
 */
export function buildFrameLaws(): Record<string, unknown> {
  return {
    laws: LAW_IDS.map((id) => ({ id, ...LAW_REGISTRY[id] })),
    coverage: lawCoverage(),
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
  // Same posture as the vocabulary: frozen after module load, so build once.
  // A refusal names a law; resolving that name must not itself need a
  // credential, or the envelope is only half-actionable.
  const laws = JSON.stringify(buildFrameLaws());
  app.get("/frame/laws", async (_req, reply) => reply.type("application/json").send(laws));
  injectOpenApi();
}
