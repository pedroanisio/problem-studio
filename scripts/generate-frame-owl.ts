// Generator for frame.owl — the FRAME OWL/Turtle ontology.
//
// frame.owl is a GENERATED artifact: it is emitted from the operator-owned
// runtime sources (ADR-0002) so it cannot silently drift from them —
//   • controlled-vocabulary individuals  ← src/domain/frame-core.ts constants
//   • entity classes                      ← src/application/crud/entities.ts ENTITIES
// Run:    npx tsx scripts/generate-frame-owl.ts            (writes static/refs/schemas/frame.owl)
// Guard:  npx tsx scripts/generate-frame-owl.ts --check    (exits 1 if the
//         committed frame.owl differs from a fresh regeneration). Exposed as
//         `npm run gen:frame-owl` / `npm run check:frame-owl`.
//
// ARCHITECTURAL REQUIREMENT (PALS's LAW): a hand-authored ontology mirror is an
// unguarded copy; generation removes the seam at the root.

import { writeFileSync } from "node:fs";

import * as core from "../src/domain/frame-core.ts";
import { ENTITIES } from "../src/application/crud/entities.ts";

const localName = (code: string): string => code.replace(/[:\-]/g, "_");

// ── Controlled-vocabulary families: [OWL class name, value list] ──────────────
// Sourced verbatim from frame-core.ts. Codes shared across families (e.g. VRF in
// both QualityStatus and AssignmentStatus) are emitted once, typed with every
// family they belong to — which is the correct modelling of a reused code.
const FAMILIES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["QualityStatus", core.QUALITY_STATUSES],
  ["LifecyclePhase", core.LIFECYCLE_PHASES],
  ["FrameLifecycleLabel", core.FRAME_LIFECYCLE_LABELS],
  ["ConfidenceLevel", core.FRAME_CONFIDENCE_LEVELS],
  ["EvidenceType", core.EVIDENCE_TYPES],
  ["ClauseType", core.CLAUSE_TYPES],
  ["ClauseStatus", core.CLAUSE_STATUSES],
  ["ProblemVerdict", core.PROBLEM_VERDICTS],
  ["NodeVerdict", core.NODE_VERDICTS],
  ["ObstructionKind", core.OBSTRUCTION_KINDS],
  ["ObstructionSeverity", core.OBSTRUCTION_SEVERITIES],
  ["ReductionDirection", core.REDUCTION_DIRECTIONS],
  ["FormalModelType", core.FORMAL_MODEL_TYPES],
  ["FormalModelStatus", core.FORMAL_MODEL_STATUSES],
  ["FrontierStatus", core.FRONTIER_STATUSES],
  ["StrategyType", core.STRATEGY_TYPES],
  ["BreakthroughOperator", core.BREAKTHROUGH_OPERATORS],
  ["DecompositionRule", core.DECOMPOSITION_RULES],
  ["StructuralOperator", core.STRUCTURAL_OPERATORS],
  ["GenerativeOperator", core.GENERATIVE_OPERATORS],
  ["AssignmentStatus", core.ASSIGNMENT_STATUSES],
  ["ClassificationLabel", core.CLASSIFICATION_LABELS],
  ["MbcCondition", core.MBC_CONDITIONS],
  ["NqCode", core.NQ_CODES],
  ["SLayer", core.S_LAYERS],
  ["TrialOutcome", core.TRIAL_OUTCOMES],
  ["FailureModeCode", core.FAILURE_MODE_CODES],
  ["Fault", core.FAULT_TYPES],
  ["HaltReason", core.HALT_REASONS],
  ["Novelty", core.NOVELTY_CODES],
  ["InsightType", core.INSIGHT_TYPES],
  ["InsightScope", core.INSIGHT_SCOPES],
  ["ArtifactType", core.ARTIFACT_TYPES],
  ["ToolClass", core.TOOL_CLASSES],
  ["GateCode", core.GATE_CODES],
  ["FormalizationLevel", core.FORMALIZATION_LEVELS],
  ["TerminationReason", core.TERMINATION_REASONS],
  ["CompositionPattern", core.COMPOSITION_PATTERNS],
  ["Rank", core.RANKS],
  ["FactKind", core.FACT_KINDS],
  ["PeerReviewStatus", core.PEER_REVIEW_STATUSES],
  ["WatchTriggerKind", core.WATCH_TRIGGER_KINDS],
  ["WatchEffect", core.WATCH_EFFECTS],
  ["WatchStatus", core.WATCH_STATUSES],
];

// Claim-state quality → defined-subclass adjective (Claim ⊓ hasQualityStatus value q)
const CLAIM_QUALITY_SUBCLASS: Record<string, string> = {
  VRF: "VerifiedClaim", RCL: "RecalledClaim", ASR: "AssertedClaim", DRV: "DerivedClaim",
  CNJ: "ConjecturalClaim", UNK: "UnknownClaim", OPN: "OpenClaim", RFT: "RefutedClaim",
};

// Family subclass hierarchy: a specific family ⊑ its parent. An individual typed
// with the specific family is the parent by subsumption, so we type it with the
// MOST-SPECIFIC family only (and drop the redundant parent).
const SUPERCLASS: Record<string, string> = {
  StructuralOperator: "BreakthroughOperator",
  GenerativeOperator: "BreakthroughOperator",
};
// After subclass reduction, the only legitimate cross-family individual sharing is
// the EPCL code reuse between QualityStatus and AssignmentStatus (VRF/DRV/CNJ).
// Any other shared local name is an accidental collision and is family-qualified.
const ALLOWED_REUSE_GROUPS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(["QualityStatus", "AssignmentStatus"]),
];

// code → the families it is declared in (raw, before reduction)
const codeFamilies = new Map<string, Set<string>>();
for (const [cls, values] of FAMILIES) {
  for (const v of values) {
    const s = codeFamilies.get(v) ?? new Set<string>();
    s.add(cls);
    codeFamilies.set(v, s);
  }
}
// Drop a family from a code's type set when a more-specific child family is present.
function reducedTypes(code: string): string[] {
  const fams = new Set(codeFamilies.get(code));
  for (const f of [...fams]) {
    if ([...fams].some((g) => g !== f && SUPERCLASS[g] === f)) fams.delete(f);
  }
  return [...fams].sort();
}
// A code keeps its clean local name iff its reduced type set is a singleton or a
// subset of a recognised reuse group; otherwise it is an accidental cross-family
// collision and each occurrence is family-qualified.
function isCleanlyShared(code: string): boolean {
  const r = reducedTypes(code);
  return r.length <= 1 || ALLOWED_REUSE_GROUPS.some((grp) => r.every((f) => grp.has(f)));
}
function codeName(family: string, code: string): string {
  return isCleanlyShared(code) ? localName(code) : `${family}_${localName(code)}`;
}

const out: string[] = [];
const P = (s = "") => out.push(s);

// ── Header ────────────────────────────────────────────────────────────────────
P("# GENERATED by scripts/generate-frame-owl.ts — DO NOT EDIT BY HAND.");
P("# Source of truth: src/domain/frame-core.ts (vocabulary) + src/application/crud/entities.ts (entities).");
P("# Regenerate: npx tsx scripts/generate-frame-owl.ts");
P("@prefix frame: <https://frame.dev/ontology#> .");
P("@prefix owl: <http://www.w3.org/2002/07/owl#> .");
P("@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .");
P("@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .");
P("@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .");
P("");
P("frame:FRAMEOntology a owl:Ontology ;");
P('  rdfs:label "FRAME Research Verification Ontology" ;');
P('  rdfs:comment "Generated from frame-core.ts + entities.ts (ADR-0002 operator-owned runtime contract)." .');
P("");

// ── Entity classes (from ENTITIES) + derived/contract classes ─────────────────
P("#".repeat(65));
P(`# Entity classes (${ENTITIES.length}, from entities.ts ENTITIES)`);
P("#".repeat(65));
P("");
for (const e of [...ENTITIES].sort((a, b) => a.name.localeCompare(b.name))) {
  P(`frame:${e.name} a owl:Class ; rdfs:label "${e.name}" ; rdfs:comment "CRUD resource /${e.resource}." .`);
}
P("");
P("# Derived / contract-only classes (no CRUD resource; computed or attached):");
P('frame:FrontierEntry a owl:Class ; rdfs:comment "DERIVED from obstructions + trials + constructions; never written via the API." .');
P("");

// ── Code-family classes + individuals ─────────────────────────────────────────
P("#".repeat(65));
P(`# Controlled-vocabulary families (${FAMILIES.length} classes)`);
P("#".repeat(65));
P("");
P('frame:ControlledCode a owl:Class ; rdfs:comment "Abstract parent of every controlled-vocabulary code family." .');
for (const [cls] of FAMILIES) {
  const parent = SUPERCLASS[cls] ? `frame:${SUPERCLASS[cls]}` : "frame:ControlledCode";
  P(`frame:${cls} a owl:Class ; rdfs:subClassOf ${parent} ; rdfs:label "${cls}" .`);
}
P("");

// Collect each individual under its resolved name (clean shared, or family-qualified
// on an accidental collision), typed with its most-specific reduced families.
const indiv = new Map<string, { label: string; classes: Set<string> }>();
for (const code of codeFamilies.keys()) {
  const reduced = reducedTypes(code);
  if (isCleanlyShared(code)) {
    const rec = indiv.get(localName(code)) ?? { label: code, classes: new Set<string>() };
    for (const c of reduced) rec.classes.add(c);
    indiv.set(localName(code), rec);
  } else {
    for (const fam of reduced) {
      const name = `${fam}_${localName(code)}`;
      const rec = indiv.get(name) ?? { label: code, classes: new Set<string>() };
      rec.classes.add(fam);
      indiv.set(name, rec);
    }
  }
}

P("#".repeat(65));
P(`# Controlled-vocabulary individuals (${indiv.size})`);
P("#".repeat(65));
P("");
for (const [ln, rec] of [...indiv.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const types = ["owl:NamedIndividual", ...[...rec.classes].sort().map((c) => `frame:${c}`)].join(", ");
  P(`frame:${ln} a ${types} ; rdfs:label "${rec.label}" .`);
}
P("");

// AllDifferent per family → the members of each family are pairwise distinct.
P("# Pairwise-distinct individuals within each family (enables OWL reasoning):");
for (const [cls, values] of FAMILIES) {
  if (values.length < 2) continue;
  const members = values.map((v) => `frame:${codeName(cls, v)}`).join(" ");
  P(`[] a owl:AllDifferent ; owl:distinctMembers ( ${members} ) . # ${cls}`);
}
P("");

// ── Classifying object properties (entity → vocab individual) ──────────────────
P("#".repeat(65));
P("# Classifying properties (link an entity to a controlled-vocabulary individual)");
P("#".repeat(65));
P("");
const CLASSIFIERS: ReadonlyArray<readonly [string, string, string]> = [
  ["hasQualityStatus", "Claim", "QualityStatus"],
  ["hasLifecyclePhase", "Claim", "LifecyclePhase"],
  ["hasEvidenceType", "Evidence", "EvidenceType"],
  ["hasFactKind", "Fact", "FactKind"],
  ["hasClauseType", "Clause", "ClauseType"],
  ["hasClauseStatus", "Clause", "ClauseStatus"],
  ["hasProblemVerdict", "Problem", "ProblemVerdict"],
  ["hasFrontierStatus", "Direction", "FrontierStatus"],
  ["hasStrategyType", "Trial", "StrategyType"],
  ["hasOperator", "Trial", "BreakthroughOperator"],
  ["hasOutcome", "Trial", "TrialOutcome"],
  ["hasFailureMode", "Trial", "FailureModeCode"],
  ["hasGate", "GateRecord", "GateCode"],
  ["hasToolClass", "GateRecord", "ToolClass"],
  ["hasObstructionKind", "Obstruction", "ObstructionKind"],
  ["hasObstructionSeverity", "Obstruction", "ObstructionSeverity"],
  ["constructionOperator", "Construction", "BreakthroughOperator"],
  ["hasReductionDirection", "Reduction", "ReductionDirection"],
  ["hasClassificationLabel", "BreakthroughClassification", "ClassificationLabel"],
  ["hasNqCode", "BreakthroughClassification", "NqCode"],
  ["hasPrimaryOperator", "BreakthroughClassification", "StructuralOperator"],
  ["hasGenerativeOperator", "BreakthroughClassification", "GenerativeOperator"],
  ["hasAssignmentStatus", "BreakthroughClassification", "AssignmentStatus"],
  ["targetsLayer", "StructuralScan", "SLayer"],
];
// Single-valued classifiers are FunctionalProperties — this is what lets a
// reasoner infer that the status-defined subclasses below are pairwise disjoint.
const FUNCTIONAL = new Set([
  "hasQualityStatus", "hasLifecyclePhase", "hasProblemVerdict", "hasFrontierStatus",
  "hasFactKind", "hasOutcome", "hasGate", "hasClassificationLabel",
]);
for (const [prop, dom, rng] of CLASSIFIERS) {
  const fn = FUNCTIONAL.has(prop) ? ", owl:FunctionalProperty" : "";
  P(`frame:${prop} a owl:ObjectProperty${fn} ; rdfs:domain frame:${dom} ; rdfs:range frame:${rng} .`);
}
P("");

// ── Relationship object properties (entity → entity) ──────────────────────────
P("#".repeat(65));
P("# Relationship properties (entity → entity)");
P("#".repeat(65));
P("");
const RELATIONS: ReadonlyArray<readonly [string, string, string, string]> = [
  // [property, domain, range, comment]
  ["hasClaim", "Problem", "Claim", ""],
  ["hasFact", "Problem", "Fact", ""],
  ["hasClause", "Problem", "Clause", ""],
  ["hasTrial", "Problem", "Trial", ""],
  ["hasDirection", "Problem", "Direction", ""],
  ["hasObstruction", "Problem", "Obstruction", ""],
  ["hasConstruction", "Problem", "Construction", ""],
  ["hasReduction", "Problem", "Reduction", ""],
  ["hasFormalModel", "Problem", "FormalModel", ""],
  ["hasProposedTrial", "Problem", "ProposedTrial", ""],
  ["hasStructuralScan", "Problem", "StructuralScan", ""],
  ["hasBreakthroughClassification", "Problem", "BreakthroughClassification", ""],
  ["hasResumption", "Problem", "Resumption", ""],
  ["hasSession", "Problem", "FrameSession", ""],
  ["hasWatchCondition", "Problem", "WatchCondition", ""],
  ["hasFinding", "Problem", "Finding", ""],
  ["hasLimitation", "Problem", "Limitation", ""],
  ["hasEvidence", "Claim", "Evidence", ""],
  ["supports", "Evidence", "Claim", "evidence supports a claim"],
  ["refutes", "Evidence", "Claim", "evidence refutes a claim"],
  ["citesWork", "Evidence", "Work", ""],
  ["derivedFrom", "Fact", "Fact", "Fact.derivedFromFactIds"],
  ["hasGateRecord", "Trial", "GateRecord", ""],
  ["executesProposal", "Trial", "ProposedTrial", "Trial.proposalId"],
  ["dischargesDirection", "Trial", "Direction", "Trial.discharges"],
  ["blocks", "Obstruction", "Construction", "Obstruction.blocks → Construction ids it kills/limits (Blocking → FR:DED, Partial → FR:BLK on dependent directions)"],
  ["classifiesTrial", "BreakthroughClassification", "Trial", "B6 classifies an executed attack"],
  ["scanOfProblem", "StructuralScan", "Problem", ""],
  // Finding bridges the research graph (its real FKs — not a Trial→* invention):
  ["findingTestsClaim", "Finding", "Claim", "Finding.testsHypothesisId"],
  ["findingSupportedByEvidence", "Finding", "Evidence", "Finding.supportedByEvidence"],
  ["observationFires", "Observation", "WatchCondition", "Observation.watchId"],
  // claim DAG (ClaimRelationshipType) — previously absent
  ["claimImplies", "Claim", "Claim", "ClaimRelationship type=implies"],
  ["claimDependsOn", "Claim", "Claim", "type=depends_on"],
  ["claimSupports", "Claim", "Claim", "type=supports"],
  ["claimContradicts", "Claim", "Claim", "type=contradicts"],
  ["claimSpecializes", "Claim", "Claim", "type=specializes"],
  ["claimRefines", "Claim", "Claim", "type=refines"],
  // audit / lifecycle edges (generic domain/range)
  ["supersedes", "Trial", "Trial", "corrections are new trials"],
  ["corrects", "ClaimCorrection", "Claim", ""],
  ["disputes", "Dispute", "Claim", ""],
  ["verifies", "Verification", "Claim", ""],
  ["agentOf", "Trial", "Agent", "the agent that ran the attempt"],
];
for (const [prop, dom, rng, comment] of RELATIONS) {
  const c = comment ? ` ; rdfs:comment "${comment}"` : "";
  P(`frame:${prop} a owl:ObjectProperty ; rdfs:domain frame:${dom} ; rdfs:range frame:${rng}${c} .`);
}
P("");
// Property characteristics on the claim research-graph (enables chain inference).
P("frame:claimImplies a owl:TransitiveProperty .");
P("frame:claimDependsOn a owl:TransitiveProperty .");
P("frame:claimSpecializes a owl:TransitiveProperty .");
P("frame:claimRefines a owl:TransitiveProperty .");
P("frame:claimContradicts a owl:SymmetricProperty .");
P("");
// Epistemic-flow inverses (Claim ← its supporting/verifying records).
P("frame:supportedBy a owl:ObjectProperty ; owl:inverseOf frame:supports ; rdfs:domain frame:Claim ; rdfs:range frame:Evidence .");
P("frame:verifiedBy a owl:ObjectProperty ; owl:inverseOf frame:verifies ; rdfs:domain frame:Claim ; rdfs:range frame:Verification .");
P('frame:resolvedBy a owl:ObjectProperty ; rdfs:domain frame:Claim ; rdfs:range frame:ClaimResolution ; rdfs:comment "Claim ← the ClaimResolution that settles it." .');
P("");

// ── Datatype properties ───────────────────────────────────────────────────────
P("#".repeat(65));
P("# Datatype properties");
P("#".repeat(65));
P("");
const DATA: ReadonlyArray<readonly [string, string]> = [
  ["statement", "xsd:string"], ["formalExpression", "xsd:string"], ["domainContext", "xsd:string"],
  ["verdictConfidence", "xsd:decimal"], ["qualifies", "xsd:boolean"], ["disputed", "xsd:boolean"],
  ["verdictCritical", "xsd:boolean"], ["affirmativeCount", "xsd:integer"], ["ref", "xsd:string"],
  ["provisional", "xsd:boolean"], // Fact.provisional — reported but not peer-confirmed
  ["version", "xsd:integer"], ["createdAt", "xsd:dateTime"], ["updatedAt", "xsd:dateTime"],
];
for (const [prop, rng] of DATA) {
  P(`frame:${prop} a owl:DatatypeProperty ; rdfs:range ${rng} .`);
}
P("");

// ── Defined claim subclasses (one per quality status) ─────────────────────────
P("#".repeat(65));
P("# Defined claim subclasses (Claim ⊓ hasQualityStatus value <q>)");
P("#".repeat(65));
P("");
for (const q of core.QUALITY_STATUSES) {
  const name = CLAIM_QUALITY_SUBCLASS[q];
  if (!name) continue;
  P(`frame:${name} a owl:Class ; rdfs:subClassOf frame:Claim ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf (`);
  P(`  frame:Claim [ a owl:Restriction ; owl:onProperty frame:hasQualityStatus ; owl:hasValue frame:${q} ] ) ] .`);
}
P("# An untrusted claim is one that is merely asserted (the SDK/server preflight boundary).");
P("frame:UntrustedClaim a owl:Class ; owl:equivalentClass frame:AssertedClaim .");
P("frame:VerifiedClaim owl:disjointWith frame:RefutedClaim, frame:UnknownClaim, frame:OpenClaim .");
P("");

// ── Method & research-topology semantics (Layer 2/3) ──────────────────────────
// Defined subclasses over the status individuals: a reasoner can now answer
// "which directions are viable / dead", "is this problem solved or impossible",
// "is this knowledge trusted" — without any procedural code. hasFrontierStatus /
// hasProblemVerdict are FunctionalProperties, so distinct hasValue restrictions
// are automatically pairwise-disjoint (no explicit disjointWith needed).
P("#".repeat(65));
P("# Frontier topology — Direction subclasses (by frontierStatus)");
P("#".repeat(65));
P("");
const DIRECTION_SUBCLASS: Record<string, string> = {
  "FR:UNT": "UntriedDirection", "FR:VIA": "ViableDirection", "FR:PRM": "PromisingDirection",
  "FR:DED": "DeadDirection", "FR:BLK": "BlockedDirection", "FR:RTY": "RetryDirection",
};
for (const fr of core.FRONTIER_STATUSES) {
  const name = DIRECTION_SUBCLASS[fr];
  if (!name) continue;
  P(`frame:${name} a owl:Class ; rdfs:subClassOf frame:Direction ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf (`);
  P(`  frame:Direction [ a owl:Restriction ; owl:onProperty frame:hasFrontierStatus ; owl:hasValue frame:${localName(fr)} ] ) ] .`);
}
P("");

P("#".repeat(65));
P("# Verdict logic — Problem subclasses (by problemVerdict)");
P("#".repeat(65));
P("");
// Named only for the verdicts whose meaning is stated in frame-vocabulary §3.1;
// V:RUV is intentionally left unnamed here (its prose label is not asserted).
const VERDICT_SUBCLASS: Record<string, string> = {
  "V:SOL": "SolvedProblem", "V:IMP": "ImpossibleProblem", "V:ENC": "ExistenceProvenProblem",
  "V:OPN": "OpenProblem", "V:UNA": "UndeterminedProblem",
};
for (const v of core.PROBLEM_VERDICTS) {
  const name = VERDICT_SUBCLASS[v];
  if (!name) continue;
  P(`frame:${name} a owl:Class ; rdfs:subClassOf frame:Problem ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf (`);
  P(`  frame:Problem [ a owl:Restriction ; owl:onProperty frame:hasProblemVerdict ; owl:hasValue frame:${localName(v)} ] ) ] .`);
}
P("");

P("#".repeat(65));
P("# PALS's Law — trust keyed to verification status, NOT to Claim-vs-Fact");
P("#".repeat(65));
P("");
P('frame:TrustedKnowledge a owl:Class ; rdfs:comment "Verified, evidence-backed knowledge. PALS: knowledge is trusted only AFTER verification — not by being a Claim or a Fact (a Fact may be provisional; a VerifiedClaim is trusted)." .');
P('frame:UntrustedKnowledge a owl:Class ; rdfs:comment "Unverified producer output (a human/LLM assertion or conjecture)." .');
P("frame:TrustedKnowledge owl:disjointWith frame:UntrustedKnowledge .");
P("frame:VerifiedClaim rdfs:subClassOf frame:TrustedKnowledge .");
P("frame:AssertedClaim rdfs:subClassOf frame:UntrustedKnowledge .");
P("frame:ConjecturalClaim rdfs:subClassOf frame:UntrustedKnowledge .");
P("");

// Contradiction model (a claim that stands in a claimContradicts relation).
P("frame:ContradictoryClaim a owl:Class ; rdfs:subClassOf frame:Claim ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf (");
P("  frame:Claim [ a owl:Restriction ; owl:onProperty frame:claimContradicts ; owl:someValuesFrom frame:Claim ] ) ] .");
// A provisional Fact is reported-but-not-peer-confirmed (Fact.provisional=true) — the
// model-grounded counterpart to a 'verified fact'; FRAME has NO Claim→Fact promotion.
P("frame:ProvisionalFact a owl:Class ; rdfs:subClassOf frame:Fact ; owl:equivalentClass [ a owl:Class ; owl:intersectionOf (");
P('  frame:Fact [ a owl:Restriction ; owl:onProperty frame:provisional ; owl:hasValue "true"^^xsd:boolean ] ) ] .');
P("");

const rendered = out.join("\n") + "\n";
const target = new URL("../static/refs/schemas/frame.owl", import.meta.url);
const summary = `${ENTITIES.length} entity classes, ${FAMILIES.length} vocab families, ${indiv.size} individuals`;

if (process.argv.includes("--check")) {
  const { readFileSync } = await import("node:fs");
  let committed = "";
  try {
    committed = readFileSync(target, "utf8");
  } catch {
    /* missing → treated as drift below */
  }
  if (committed !== rendered) {
    console.error("[frame.owl] DRIFT: committed frame.owl differs from frame-core.ts + entities.ts.");
    console.error("           Run `npm run gen:frame-owl` and commit the result.");
    process.exit(1);
  }
  console.log(`[frame.owl] up to date (${summary}).`);
} else {
  writeFileSync(target, rendered);
  console.log(`[frame.owl] generated: ${summary}.`);
}
