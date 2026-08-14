// HUMAN-OWNED (src/application extension zone).
// FRAME Phase 1 — RDF read-only mirror. A DETERMINISTIC projection of a
// problem's frame_core rows into RDF/Turtle (product-definition §3.2 + Appendix
// A), exposed read-only at GET /problems/:id/export.
//
// This is the SQL-native realization of the roadmap's "RDF triple store
// (read-only mirror)": rather than standing up Virtuoso/RDF4J, the SQL store
// stays the source of truth and this module serializes it to RDF on demand. The
// curated entity/property equivalences are emitted as owl:sameAs /
// owl:equivalentProperty, so the export also carries the per-problem ontology.
//
// ARCHITECTURAL CONTRACT (PALS's LAW): pure data reshaping, no model calls. The
// output is a deterministic function of the rows; nothing is inferred.

import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { currentDb } from "../../generated/db.js";
import { Errors } from "../errors/factories.js";
import { APPLICATION_AUTH_SCHEMES, authenticate } from "../../generated/middleware/auth.js";
import { rateLimit } from "../../generated/middleware/rateLimit.js";
import { attachTenant, withRequestTenant } from "../../generated/middleware/tenant.js";
import { authorize, POLICIES, ROLE_PREDICATES } from "../../generated/middleware/rbac.js";
import { openapi } from "../../generated/openapi.js";
import { canonicalize } from "../../domain/dedup.js";
import {
  agents,
  citations,
  claims,
  entityEquivalences,
  evidence,
  facts,
  findings,
  problems,
  propertyEquivalences,
  works,
} from "../../generated/db/schema.js";

const ANY = (x: unknown) => x as any;
const READ_ROLES = ["viewer", "researcher", "admin"];
const BASE = "https://frame.local";

// ── RDF bundle (the serializer's pure input) ─────────────────────────────────
export interface RdfBundle {
  problem: {
    id: string; title: string; domain: string; target: string; description?: string | null;
    problemVerdict?: string | null; verdictConfidence?: string | number | null;
  };
  claims: Array<{
    id: string; statement: string; kind: string; lifecycleStatus: string;
    subject?: string | null; predicate?: string | null; object?: string | null;
    agentId?: string | null; canonicalForm?: string | null;
  }>;
  facts: Array<{ id: string; statement: string; kind: string; truthValue: string; subject?: string | null; predicate?: string | null; object?: string | null }>;
  works: Array<{ id: string; kind: string; title: string; year?: number | null; doi?: string | null }>;
  citations: Array<{ id: string; citingClaimId: string; citedWorkId: string; kind: string; rationale?: string | null }>;
  // workId is optional: generated evidence (computation/witness/enumeration)
  // legitimately cites no source work — it must NOT mint a `work/null` IRI.
  evidence: Array<{ id: string; claimId: string; workId?: string | null; supports: boolean; kind: string; evidenceType?: string | null }>;
  findings: Array<{ id: string; statement: string; testsHypothesisId?: string | null; outcome?: string | null }>;
  // Agents referenced by `claim.assertedBy`, so the provenance edge resolves to a
  // declared node instead of dangling.
  agents: Array<{ id: string; name: string; type?: string | null }>;
  entityEquivalences: Array<{ entityA: string; entityB: string; confidence?: string | number | null }>;
  propertyEquivalences: Array<{ propertyA: string; propertyB: string; confidence?: string | number | null }>;
}

// ── Turtle helpers ───────────────────────────────────────────────────────────
/** Escape a Turtle string literal body (RDF 1.1 §6.4). */
function lit(s: string): string {
  return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
}
/** A path-safe IRI segment (no spaces / IRI-reserved chars). */
const seg = (s: string): string => encodeURIComponent(s);
const iri = (kind: string, id: string): string => `<${BASE}/${kind}/${seg(id)}>`;
/** Emit a Turtle node: `subj a type ; p o ; … .` from non-empty predicate pairs. */
function block(subject: string, type: string, pairs: Array<[string, string]>): string {
  return [`${subject} a ${type}`, ...pairs.map(([p, o]) => `  ${p} ${o}`)].join(" ;\n") + " .";
}
/** Ontology IRIs are minted from the CANONICAL label so ap:about lines up with
 *  the owl:sameAs assertions (same normalization as the dedup matcher). */
const entIri = (label: string): string => `<${BASE}/entity/${seg(canonicalize(label))}>`;
const propIri = (label: string): string => `<${BASE}/property/${seg(canonicalize(label))}>`;

/**
 * Serialize a problem bundle to RDF/Turtle. Pure and deterministic: the same
 * bundle always yields byte-identical output (rows are emitted in array order).
 */
export function toTurtle(b: RdfBundle): string {
  const L: string[] = [];
  L.push("@prefix ap:   <https://example.org/academic-paper/> .");
  L.push("@prefix owl:  <http://www.w3.org/2002/07/owl#> .");
  L.push("@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .");
  L.push("@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .");
  L.push("");

  // Problem (carries its verdict + derived confidence so the export states the
  // problem's status, not just its statement).
  const probPairs: Array<[string, string]> = [
    ["ap:title", lit(b.problem.title)],
    ["ap:domain", lit(b.problem.domain)],
    ["ap:target", lit(b.problem.target)],
  ];
  if (b.problem.problemVerdict) probPairs.push(["ap:problemVerdict", lit(b.problem.problemVerdict)]);
  if (b.problem.verdictConfidence != null)
    probPairs.push(["ap:verdictConfidence", `"${String(b.problem.verdictConfidence)}"^^xsd:decimal`]);
  if (b.problem.description) probPairs.push(["ap:description", lit(b.problem.description)]);
  L.push(block(iri("problem", b.problem.id), "ap:Problem", probPairs));
  L.push("");

  // Agents (declared so `ap:assertedBy` resolves to a real node, not a dangling IRI).
  for (const a of b.agents) {
    const pairs: Array<[string, string]> = [["rdfs:label", lit(a.name)]];
    if (a.type) pairs.push(["ap:agentType", lit(a.type)]);
    L.push(block(iri("agent", a.id), "ap:Agent", pairs));
    L.push("");
  }

  // Claims
  for (const c of b.claims) {
    const lines = [`${iri("claim", c.id)} a ap:Claim ;`];
    lines.push(`  ap:statement ${lit(c.statement)} ;`);
    lines.push(`  ap:kind ${lit(c.kind)} ;`);
    lines.push(`  ap:lifecycleStatus ${lit(c.lifecycleStatus)} ;`);
    if (c.agentId) lines.push(`  ap:assertedBy ${iri("agent", c.agentId)} ;`);
    if (c.subject) lines.push(`  ap:about ${entIri(c.subject)} ;`);
    if (c.predicate) lines.push(`  ap:measuredProperty ${propIri(c.predicate)} ;`);
    if (c.object) lines.push(`  ap:object ${lit(c.object)} ;`);
    lines.push(`  ap:inProblem ${iri("problem", b.problem.id)} .`);
    L.push(lines.join("\n"));
    L.push("");
  }

  // Facts
  for (const f of b.facts) {
    const lines = [`${iri("fact", f.id)} a ap:Fact ;`];
    lines.push(`  ap:statement ${lit(f.statement)} ;`);
    lines.push(`  ap:kind ${lit(f.kind)} ;`);
    lines.push(`  ap:truthValue ${lit(f.truthValue)} ;`);
    if (f.subject) lines.push(`  ap:about ${entIri(f.subject)} ;`);
    if (f.predicate) lines.push(`  ap:measuredProperty ${propIri(f.predicate)} ;`);
    lines.push(`  ap:inProblem ${iri("problem", b.problem.id)} .`);
    L.push(lines.join("\n"));
    L.push("");
  }

  // Works
  for (const w of b.works) {
    const lines = [`${iri("work", w.id)} a ap:Work ;`];
    lines.push(`  ap:title ${lit(w.title)} ;`);
    lines.push(`  ap:workKind ${lit(w.kind)}${w.year != null || w.doi ? " ;" : " ."}`);
    if (w.year != null) lines.push(`  ap:year "${w.year}"^^xsd:integer${w.doi ? " ;" : " ."}`);
    if (w.doi) lines.push(`  ap:doi ${lit(w.doi)} .`);
    L.push(lines.join("\n"));
    L.push("");
  }

  // Citations (CiTO-typed claim → work)
  for (const c of b.citations) {
    const lines = [`${iri("citation", c.id)} a ap:Citation ;`];
    lines.push(`  ap:citingClaimId ${iri("claim", c.citingClaimId)} ;`);
    lines.push(`  ap:citedWorkId ${iri("work", c.citedWorkId)} ;`);
    lines.push(`  ap:kind ${lit(c.kind)}${c.rationale ? " ;" : " ."}`);
    if (c.rationale) lines.push(`  ap:rationale ${lit(c.rationale)} .`);
    L.push(lines.join("\n"));
    L.push("");
  }

  // Evidence (workId omitted for generated evidence; evidenceType preserves the
  // FRAME strength tier E:PRF > E:CMP > E:ENM > E:REF > E:HEU …).
  for (const e of b.evidence) {
    const pairs: Array<[string, string]> = [["ap:claimId", iri("claim", e.claimId)]];
    if (e.workId) pairs.push(["ap:workId", iri("work", e.workId)]);
    pairs.push(["ap:supports", e.supports ? "true" : "false"]);
    pairs.push(["ap:kind", lit(e.kind)]);
    if (e.evidenceType) pairs.push(["ap:evidenceType", lit(e.evidenceType)]);
    L.push(block(iri("evidence", e.id), "ap:Evidence", pairs));
    L.push("");
  }

  // Findings
  for (const f of b.findings) {
    const lines = [`${iri("finding", f.id)} a ap:Finding ;`];
    lines.push(`  ap:statement ${lit(f.statement)}${f.testsHypothesisId || f.outcome ? " ;" : " ."}`);
    if (f.testsHypothesisId) lines.push(`  ap:testsHypothesisId ${iri("claim", f.testsHypothesisId)}${f.outcome ? " ;" : " ."}`);
    if (f.outcome) lines.push(`  ap:outcome ${lit(f.outcome)} .`);
    L.push(lines.join("\n"));
    L.push("");
  }

  // Ontology (curated equivalences → OWL)
  if (b.entityEquivalences.length || b.propertyEquivalences.length) {
    L.push("# Ontology — curated equivalences (FRAME Phase 1a)");
    for (const e of b.entityEquivalences) L.push(`${entIri(e.entityA)} owl:sameAs ${entIri(e.entityB)} .`);
    for (const p of b.propertyEquivalences) L.push(`${propIri(p.propertyA)} owl:equivalentProperty ${propIri(p.propertyB)} .`);
    L.push("");
  }

  return L.join("\n");
}

// ── DB → bundle ──────────────────────────────────────────────────────────────
async function buildBundle(problemId: string): Promise<RdfBundle | null> {
  const prob = await ANY(currentDb().select().from(problems)).where(eq(problems.id, problemId)).limit(1);
  if (!prob.length) return null;

  const [claimRows, factRows, citationRows, evidenceRows, findingRows, entEq, propEq] = await Promise.all([
    ANY(currentDb().select().from(claims)).where(eq(claims.problemId, problemId)),
    ANY(currentDb().select().from(facts)).where(eq(facts.problemId, problemId)),
    ANY(currentDb().select().from(citations)).where(eq(citations.problemId, problemId)),
    ANY(currentDb().select().from(evidence)).where(eq(evidence.problemId, problemId)),
    ANY(currentDb().select().from(findings)).where(eq(findings.problemId, problemId)),
    ANY(currentDb().select().from(entityEquivalences)).where(eq(entityEquivalences.problemId, problemId)),
    ANY(currentDb().select().from(propertyEquivalences)).where(eq(propertyEquivalences.problemId, problemId)),
  ]);

  const workIds = Array.from(
    new Set<string>([
      ...citationRows.map((c: any) => c.citedWorkId),
      ...evidenceRows.map((e: any) => e.workId),
    ].filter(Boolean)),
  );
  const workRows = workIds.length
    ? await ANY(currentDb().select().from(works)).where(inArray(works.id, workIds))
    : [];

  // Agents referenced as claim asserters — declared so `ap:assertedBy` resolves.
  const agentIds = Array.from(new Set<string>(claimRows.map((c: any) => c.agentId).filter(Boolean)));
  const agentRows = agentIds.length
    ? await ANY(currentDb().select({ id: agents.id, name: agents.name, type: agents.type }).from(agents)).where(
        inArray(agents.id, agentIds),
      )
    : [];

  return {
    problem: prob[0],
    claims: claimRows,
    facts: factRows,
    works: workRows,
    citations: citationRows,
    evidence: evidenceRows,
    findings: findingRows,
    agents: agentRows,
    entityEquivalences: entEq,
    propertyEquivalences: propEq,
  } as RdfBundle;
}

/** Serialize a problem's RDF mirror to Turtle, or null if the problem is absent.
 *  Shared by the export route and the triple-store sync route. */
export async function serializeProblem(problemId: string): Promise<string | null> {
  const bundle = await buildBundle(problemId);
  return bundle ? toTurtle(bundle) : null;
}

async function exportProblem(req: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  await authenticate(req, [...APPLICATION_AUTH_SCHEMES]);
  rateLimit(req, reply);
  attachTenant(req);
  authorize(req, "ExportProblemRdf");

  return withRequestTenant(req, async () => {
    const id = (req.params as { problemId: string }).problemId;
    const bundle = await buildBundle(id);
    if (!bundle) throw Errors.notFound({ resource: "Problem", id, path: "/problemId" });
    reply.code(200).header("Content-Type", "text/turtle; charset=utf-8");
    return toTurtle(bundle);
  });
}

function injectOpenApi(): void {
  const paths = openapi.paths as Record<string, unknown>;
  const problem = { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } };
  paths["/problems/{problemId}/export"] = {
    get: {
      operationId: "ExportProblemRdf",
      summary: "Export a problem as RDF/Turtle (read-only RDF mirror — FRAME Phase 1)",
      tags: ["rdf"],
      parameters: [{ name: "problemId", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": { description: "RDF/Turtle", content: { "text/turtle": { schema: { type: "string" } } } },
        "401": { description: "unauthorized", content: problem },
        "403": { description: "forbidden", content: problem },
        "404": { description: "not_found", content: problem },
      },
    },
  };
}

/** Register the read-only RDF mirror route + its RBAC policy. */
export function registerRdfExportRoutes(app: FastifyInstance<any, any, any, any, any>): void {
  POLICIES["ExportProblemRdf"] = { schemes: [...APPLICATION_AUTH_SCHEMES], combinator: "one_of" };
  ROLE_PREDICATES["ExportProblemRdf"] = (ctx) => {
    const subject = ctx["subject"] as { roles?: unknown } | undefined;
    const roles = Array.isArray(subject?.roles) ? (subject!.roles as unknown[]) : [];
    return READ_ROLES.some((r) => roles.includes(r));
  };
  app.get("/problems/:problemId/export", exportProblem);
  injectOpenApi();
}
