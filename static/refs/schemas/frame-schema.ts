// ═══════════════════════════════════════════════════════════════════════════
// FRAME — Contract Schemas (Zod design reference)
//
// Disclaimer: nothing here should be taken for granted. These are the contract
// schemas for the consolidation in FRAME-Umbrella-Consolidation.md. Terms are
// defined in frame-vocabulary.md and are NOT redefined here. The Drizzle
// storage columns mirror these; see the migration notes at the foot of the file.
//
// Runtime authority note (ADR-0002): this file is a convergence target and
// design reference, not the active server contract. The operator-owned runtime
// contract is `src/generated/db/schema.ts` + `src/application/crud/entities.ts`
// + `src/domain/frame-core.ts`. Regression tests import this module to keep
// its mirrored code families aligned with those runtime sources.
//
// Scope of change vs. the current Substrate:
//   • Claim gains the 2D state (qualityStatus + lifecyclePhase); the old
//     lifecycleStatus + confidenceLevel become DERIVED, read-only views.
//   • Fact.kind narrows to the 4-value set; an optional epistemicCategory holds
//     the former 8-value taxonomy.
//   • Evidence gains evidenceType (strength).
//   • NEW entities: Trial, FrontierEntry (derived), Resumption, Limitation.
// ═══════════════════════════════════════════════════════════════════════════

import { z } from "zod";

// This design reference historically used @hono/zod-openapi's `.openapi()`
// annotation method. The backend does not depend on that package at runtime, so
// keep the annotations as no-op metadata calls when this file is imported by
// drift-guard tests.
const zodTypePrototype = (z.ZodType as unknown as { prototype: { openapi?: (name?: string) => unknown } }).prototype;
zodTypePrototype.openapi ??= function openapi() {
  return this;
};

// ── Shared scalars ───────────────────────────────────────────────────────────
const Id = z.string();
const Timestamp = z.string().datetime();
// D1 — temporal fields stamped on every persisted entity.
const FrameMeta = { createdAt: Timestamp, updatedAt: Timestamp.optional() };

// ── Enums (mirror frame-vocabulary.md exactly) ───────────────────────────────

export const QualityStatus = z.enum([
  "VRF", "RCL", "ASR", "DRV", "CNJ", "UNK", "OPN", "RFT",
]).openapi("QualityStatus");

export const LifecyclePhase = z.enum([
  "ACT", "CTD", "SUP", "VAC",
]).openapi("LifecyclePhase");

export const FrameLifecycleLabel = z.enum([
  "asserted", "assumed", "proven", "refuted", "superseded",
]).openapi("FrameLifecycleLabel"); // DERIVED — never written directly

export const ConfidenceLevel = z.enum([
  "speculative", "low", "moderate", "high", "verified",
]).openapi("ConfidenceLevel"); // DERIVED from quality

export const EvidenceType = z.enum([
  "E:PRF", "E:CMP", "E:ENM", "E:REF", "E:DRV", "E:WIT",
  "E:RCL", "E:HEU", "E:AUT", "E:CTR", "E:NIL", "E:COD",
]).openapi("EvidenceType");

export const ClauseType = z.enum([
  "CL:UNV", "CL:EXT", "CL:POST", "CL:INV", "CL:PRE",
]).openapi("ClauseType");
export const ClauseStatus = z.enum([
  "CS:SAT", "CS:VIO", "CS:UCK", "CS:UPV",
]).openapi("ClauseStatus");

export const ProblemVerdict = z.enum([
  "V:SOL", "V:RUV", "V:IMP", "V:ENC", "V:OPN", "V:UNA",
]).openapi("ProblemVerdict");
export const NodeVerdict = z.enum([
  "PROVED", "CONFIRMED", "PLAUSIBLE", "IMPLAUSIBLE",
  "REFUTED", "UNDETERMINED", "UNREACHABLE",
]).openapi("NodeVerdict");

export const StrategyType = z.enum([
  "ST:CON", "ST:RED", "ST:DEC", "ST:SEA", "ST:PRB", "ST:ALG",
  "ST:OBS", "ST:BND", "ST:ANA", "ST:DEL", "ST:VER",
]).openapi("StrategyType");

export const BreakthroughOperator = z.enum([
  "SBO-1", "SBO-2", "SBO-3", "SBO-4", "SBO-5", "SBO-6", "SBO-7", "GBO-1", "GBO-2",
]).openapi("BreakthroughOperator");
export const DecompositionRule = z.enum([
  "LDR-1", "LDR-2", "LDR-3", "LDR-4", "LDR-5", "LDR-6", "LDR-7", "GEN-1", "GEN-2",
]).openapi("DecompositionRule");
// BCP-VOCAB §6.1 partition of BreakthroughOperator: structural (SBO, may be
// CL:PRI) vs. generative (GBO, only ever CL:GEN). Used by §6.3 classification.
export const StructuralOperator = z.enum([
  "SBO-1", "SBO-2", "SBO-3", "SBO-4", "SBO-5", "SBO-6", "SBO-7",
]).openapi("StructuralOperator");
export const GenerativeOperator = z.enum([
  "GBO-1", "GBO-2",
]).openapi("GenerativeOperator");
// BCP-VOCAB §6.3 operational-core code families.
export const AssignmentStatus = z.enum([
  "VRF", "DRV", "CNJ", "DISPUTED",
]).openapi("AssignmentStatus"); // VRF/DRV/CNJ reuse EPCL quality codes; DISPUTED is net-new
export const ClassificationLabel = z.enum([
  "CL:PRI", "CL:SEC", "CL:GEN", "CL:UNC", "CL:DIS",
]).openapi("ClassificationLabel");
export const NqCode = z.enum([
  "NQ:WFR", "NQ:CNF", "NQ:ENG", "NQ:REF",
]).openapi("NqCode");

// A proposed/executed move may use either family: breakthrough (SBO/GBO) or
// decomposition (LDR/GEN). A decomposition-strategy plan must be able to name
// its decomposition operator.
export const AnyOperator = z.enum([
  "SBO-1", "SBO-2", "SBO-3", "SBO-4", "SBO-5", "SBO-6", "SBO-7", "GBO-1", "GBO-2",
  "LDR-1", "LDR-2", "LDR-3", "LDR-4", "LDR-5", "LDR-6", "LDR-7", "GEN-1", "GEN-2",
]).openapi("AnyOperator");

export const Outcome = z.enum([
  "TO:SOL", "TO:PAR", "TO:FAL", "TO:EXC", "TO:DEF", "TO:SUP",
]).openapi("Outcome");
export const FailureModeCode = z.enum([
  "FM:SUN", "FM:SIN", "FM:PRE", "FM:EXE", "FM:EXI", "FM:CPX", "FM:KNG", "FM:UND",
]).openapi("FailureModeCode");
export const Fault = z.enum([
  "Strategy", "Execution", "Neither", "Unknown",
]).openapi("Fault");
export const HaltReason = z.enum([
  "HR:CMP", "HR:CTR", "HR:CPX", "HR:DEP", "HR:ERR", "HR:INF", "HR:ABN", "HR:EXT",
]).openapi("HaltReason");
export const FrontierStatus = z.enum([
  "FR:UNT", "FR:VIA", "FR:PRM", "FR:DED", "FR:BLK", "FR:RTY",
]).openapi("FrontierStatus");
export const InsightType = z.enum([
  "IN:EXC", "IN:CST", "IN:RED", "IN:BND", "IN:STR", "IN:TOL", "IN:NEG", "IN:BRG",
]).openapi("InsightType");
export const InsightScope = z.enum([
  "IS:LOC", "IS:FAM", "IS:UNI", "IS:TRN",
]).openapi("InsightScope");
export const ArtifactType = z.enum([
  "AR:PSL", "AR:CMP", "AR:PRF", "AR:COD", "AR:RED", "AR:DAT", "AR:FRM",
]).openapi("ArtifactType");
export const Novelty = z.enum([
  "NV:NEW", "NV:VAR", "NV:RTY", "NV:ISO",
]).openapi("Novelty");

export const FactKind = z.enum([
  "given", "definitional", "constraint", "derived",
]).openapi("FactKind");

// A1 — obstruction (a proven negative result that kills a strategy class)
export const ObstructionKind = z.enum([
  "Algebraic", "NumberTheoretic", "Combinatorial",
  "Computational", "Cohomological", "Spectral",
]).openapi("ObstructionKind");
export const ObstructionSeverity = z.enum([
  "Blocking", "Partial",
]).openapi("ObstructionSeverity"); // Blocking → FR:DED, Partial → FR:BLK

// A2 — claim-to-claim dependency (mirrors the existing FactRelationship)
export const ClaimRelationshipType = z.enum([
  "implies", "depends_on", "supports", "contradicts", "specializes", "refines",
]).openapi("ClaimRelationshipType");

// A4 — reduction direction (problem→problem map)
export const ReductionDirection = z.enum([
  "Sufficient", "Necessary", "Equivalent",
]).openapi("ReductionDirection");

// ── Claim state (2D) + derivations ───────────────────────────────────────────

export const ClaimState = z.object({
  quality: QualityStatus,
  lifecycle: LifecyclePhase,
}).openapi("ClaimState");
export type TClaimState = z.infer<typeof ClaimState>;

// Reachability guard (frame-vocabulary §1.2). Returns true if the pair is legal.
export function isLegalClaimState({ quality, lifecycle }: TClaimState): boolean {
  if (quality === "UNK") return lifecycle === "ACT";
  if (quality === "OPN") return lifecycle === "ACT" || lifecycle === "SUP";
  if (quality === "RFT") return lifecycle === "SUP";
  return true; // VRF×CTD legal but transient — enforced at the session boundary
}

// The five product-facing names are DERIVED, never stored as source of truth.
export function frameLifecycleLabel(
  s: TClaimState,
  usedAsPremise = false,
): z.infer<typeof FrameLifecycleLabel> {
  if (s.quality === "RFT") return "refuted";
  if (s.lifecycle === "SUP") return "superseded";
  if (s.quality === "VRF") return "proven";
  if (s.quality === "CNJ" || usedAsPremise) return "assumed";
  return "asserted";
}

// Confidence band is DERIVED from quality (vocabulary §1.3); never assigned.
// Bounded by the evidence gate (ADR-0035): RCL and ASR are admitted with no
// evidence the gate checks, so they sit below DRV; no status earns "high".
export function frameConfidenceLevel(
  q: z.infer<typeof QualityStatus>,
): z.infer<typeof ConfidenceLevel> {
  switch (q) {
    case "VRF": return "verified";
    case "DRV": return "moderate";
    case "RCL": case "ASR": case "CNJ": return "low";
    default: return "speculative"; // UNK, OPN, RFT
  }
}

// ── Claim (revised) ──────────────────────────────────────────────────────────

export const ClaimCreate = z.object({
  problemId: Id,
  agentId: Id,
  statement: z.string().min(1),
  formalExpression: z.string().min(1).optional(),
  domainContext: z.string().min(1),
  kind: z.enum([
    "descriptive", "interpretive", "normative", "methodological",
    "empirical", "definitional", "postulate", "hypothesis",
  ]),
  qualityStatus: QualityStatus.default("ASR"),
  lifecyclePhase: LifecyclePhase.default("ACT"),
  // NOTE: lifecycleStatus + confidenceLevel are NOT accepted on write — derived.
}).openapi("ClaimCreate");

export const Claim = ClaimCreate.extend({
  id: Id,
  // Derived, read-only views (server-computed from the 2D state):
  lifecycleLabel: FrameLifecycleLabel,
  confidenceLevel: ConfidenceLevel,
  createdAt: Timestamp,
  updatedAt: Timestamp,
  version: z.number().int().min(1),
}).openapi("Claim");

// ── Fact (revised: 4-value kind; former taxonomy → optional epistemicCategory) ─

export const FactCreate = z.object({
  problemId: Id,
  statement: z.string().min(1),
  domainContext: z.string().min(1),
  kind: FactKind,
  epistemicCategory: z.enum([
    "descriptive", "interpretive", "normative", "methodological",
    "empirical", "definitional", "postulate", "hypothesis",
  ]).optional(),
  derivedFromFactIds: z.array(Id).optional(), // required when kind = "derived"
  provisional: z.boolean().optional(),   // reported but not yet peer-confirmed (e.g. a preprint)
  createdAt: Timestamp.optional(), updatedAt: Timestamp.optional(),
}).superRefine((v, ctx) => {
  if (v.kind === "derived" && (!v.derivedFromFactIds || v.derivedFromFactIds.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "derived facts require derivedFromFactIds" });
  }
}).openapi("FactCreate");

// ── Evidence (revised: adds evidenceType strength) ───────────────────────────

export const EvidenceCreate = z.object({
  problemId: Id,
  claimId: Id,
  workId: Id.optional(),          // in-session E:CMP/E:HEU/E:WIT need no published work…
  quotationId: Id.optional(),
  supports: z.boolean(),
  kind: z.enum([
    "data", "derivation", "citation", "observation", "exemplar",
    "textual-passage", "thought-experiment", "experiment", "expert-opinion",
  ]),
  evidenceType: EvidenceType, // NEW: strength tier; gates the quality a claim may reach
  addedByAgentId: Id,
  addedAt: Timestamp,
  note: z.string().optional(),
  createdAt: Timestamp.optional(), updatedAt: Timestamp.optional(),
}).superRefine((v, ctx) => {
  // …but a reference/recall tag MUST cite the work (the Verification Law).
  if ((v.evidenceType === "E:REF" || v.evidenceType === "E:RCL") && !v.workId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${v.evidenceType} requires workId` });
  }
}).openapi("EvidenceCreate");

// ═══════════════════════════════════════════════════════════════════════════
// NEW ENTITIES — attempt memory (adapted from TRAIL; the C7 gaps restored:
// timestamp, supersedes, blockedBy, and a `discharges` link to the frontier)
// ═══════════════════════════════════════════════════════════════════════════

export const Strategy = z.object({
  type: StrategyType,
  operator: BreakthroughOperator.optional(),     // which SBO/GBO the scan chose
  decomposition: DecompositionRule.optional(),   // or which LDR/GEN rule
  description: z.string().min(1),
  basis: z.enum(["SB:TXT", "SB:LIT", "SB:DRV", "SB:HEU", "SB:ELM", "SB:CNT", "SB:EXT"]),
  novelty: Novelty,
  prerequisites: z.array(z.string()).default([]),
}).openapi("Strategy");

export const Step = z.object({
  index: z.number().int().nonnegative(),
  action: z.string(),
  output: z.string().optional(),
  status: QualityStatus,       // epistemic status of the step output
  evidence: EvidenceType,      // its evidence tier (E:HEU unless a gate was passed)
  note: z.string().optional(),
}).openapi("Step");

export const Execution = z.object({
  stepsCompleted: z.number().int().nonnegative(),
  stepsTotal: z.union([z.number().int().positive(), z.literal("?")]),
  haltedAt: z.string().optional(),
  haltedReason: HaltReason,
  steps: z.array(Step),
  // A5 — quantitative progress signals (e.g. spectral defect, p95 wait): lets
  // the frontier see an approach stalling rather than only pass/fail.
  // Plural since ADR-0003 (D3): a replicated computational trial reports
  // several measurements at once. `interval` states a confidence interval —
  // the honest form of an E:CMP-partial value (isExact stays the E:ENM/E:PRF
  // boundary; a CI never makes a value exact).
  progressMetrics: z.array(z.object({
    label: z.string(),
    value: z.number(),
    unit: z.string().optional(),
    direction: z.enum(["minimize", "maximize"]).optional(), // absent ⇒ pure measurement
    target: z.number().optional(),
    isExact: z.boolean().default(false), // false ⇒ evidence is E:CMP-partial / E:HEU, not E:ENM/E:PRF
    interval: z.object({
      lo: z.number(),
      hi: z.number(),
      confidence: z.number().min(0).max(1),
    }).optional(),
  })).optional(),
}).openapi("Execution");

export const Insight = z.object({
  id: z.string().regex(/^I-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/),
  type: InsightType,
  scope: InsightScope,
  confidence: EvidenceType,
  statement: z.string().min(1),
  actionable: z.boolean(),
}).openapi("Insight");

export const Residue = z.object({
  reusable: z.boolean(),
  artifacts: z.array(z.object({ type: ArtifactType, description: z.string() })),
  reuseConditions: z.string().optional(),
}).openapi("Residue");

// ADR-0003 (D1/D2) — first-class artifact rows, converging trail.ttl §9.2
// (trail:Artifact: type, location, verified) and adopting the RE-CRT 6.2
// EvidenceBundle receipt discipline (manifestRoot = Merkle root over file
// contents, never an archive digest; bundleDigest covers transport). Residue
// keeps its inline prose shape; rows that carry DATA live here. Integrity
// gate: verified ⇒ manifestRoot ∨ (content ∧ bundleDigest) — a receipt
// certifies integrity and completeness, not correctness.
export const TrialArtifactCreate = z.object({
  problemId: Id,
  trialId: Id,
  kind: ArtifactType,
  description: z.string().min(1),
  mediaType: z.string().optional(),
  content: z.unknown().optional(),      // inline structured payload (API-body scale)
  bundlePath: z.string().optional(),    // external location (trail:artifactLocation)
  manifestRoot: z.string().optional(),  // content address (RE-CRT 6.2 recrt:manifestRoot)
  bundleDigest: z.string().optional(),  // transport digest (recrt:bundleDigest)
  verified: z.boolean().default(false), // trail:artifactVerified, gated as above
}).openapi("TrialArtifactCreate");

export const TrialArtifact = TrialArtifactCreate.extend({
  id: Id, version: z.number().int().min(1), ...FrameMeta,
}).openapi("TrialArtifact");

export const TrialCreate = z.object({
  problemId: Id,
  studioId: Id.optional(),
  parent: Id.nullable().default(null),
  agentId: Id,
  timestamp: Timestamp,                 // restored (TRAIL T-1..T-4 ordering)
  targets: z.array(Id),                 // EPCL clause ids this trial aims to resolve
  discharges: Id.optional(),            // the FrontierEntry this trial executes
  proposalId: Id.optional(),            // B1: the ProposedTrial this executes (plan→run trace)
  strategy: Strategy,
  execution: Execution,
  outcome: Outcome,
  failureMode: z.object({ code: FailureModeCode, fault: Fault, detail: z.string() }).optional(),
  insights: z.array(Insight).default([]),
  residue: Residue.optional(),
  supersedes: Id.nullable().default(null), // restored: corrections are new trials
  blockedBy: z.array(Id).default([]),      // restored: ids of FAILED/EXCLUDED trials
  provenance: z.string().optional(),       // C6: source file/session; merge key for dedup
  // ADR-0003 (D6): the parameter point this trial executed (sweep overrides,
  // seed block). With `parent`, an experiment design is parent trial =
  // invocation, one child trial per design point.
  parameters: z.record(z.string(), z.unknown()).optional(),
}).superRefine((v, ctx) => {
  // Failure is information (TRAIL AX-T1): a failed trial must carry an insight.
  if (v.outcome === "TO:FAL" && v.insights.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "TO:FAL requires ≥1 insight" });
  }
  if (v.outcome === "TO:FAL" && !v.failureMode) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "TO:FAL requires a failureMode" });
  }
}).openapi("TrialCreate");

export const Trial = TrialCreate.extend({ id: Id, version: z.number().int().min(1), ...FrameMeta }).openapi("Trial");

// A2 — claim DAG edge (restores acyclicity / candidate-integrity invariants)
export const ClaimRelationshipCreate = z.object({
  problemId: Id,
  fromClaimId: Id,
  toClaimId: Id,
  type: ClaimRelationshipType,
  rationale: z.string().optional(),
}).openapi("ClaimRelationshipCreate");
export const ClaimRelationship = ClaimRelationshipCreate
  .extend({ id: Id, ...FrameMeta }).openapi("ClaimRelationship");

// A3 — a reusable construction/method template (NOT one attempt). A Trial
// references the construction it instantiates; `coverage` is queryable, so the
// frontier question "which family covers this order?" is data, not prose.
export const ConstructionCreate = z.object({
  problemId: Id,
  name: z.string().min(1),
  inputSpec: z.string(),                       // when the method applies
  outputSpec: z.string(),                      // what it yields
  method: z.string(),
  coverage: z.string(),                        // the orders/region it covers
  operator: BreakthroughOperator.optional(),   // the SBO/GBO it embodies, if any
  failureAt: z.array(z.object({
    instance: z.string(),                      // e.g. "n = 668"
    reason: z.string(),
    obstructionId: Id.optional(),
  })).default([]),
  references: z.array(Id).default([]),         // Work ids
}).openapi("ConstructionCreate");
export const Construction = ConstructionCreate.extend({ id: Id, ...FrameMeta }).openapi("Construction");

// A1 — first-class obstruction. A proven negative result; its effect is to mark
// constructions DEAD/BLOCKED on the frontier. This is the missing input that
// makes the frontier genuinely derivable.
export const ObstructionCreate = z.object({
  problemId: Id,
  kind: ObstructionKind,
  description: z.string(),
  formalStatement: z.string(),
  severity: ObstructionSeverity,
  blocks: z.array(Id),                         // Construction ids it kills/limits
  // an obstruction is itself a claim; it carries the evidence that proves it
  qualityStatus: QualityStatus.default("VRF"),
  evidenceType: EvidenceType.default("E:PRF"),
  verifiedBy: z.string().optional(),           // the check that establishes it
}).openapi("ObstructionCreate");
export const Obstruction = ObstructionCreate.extend({ id: Id, ...FrameMeta }).openapi("Obstruction");

// A4 — first-class reduction (problem→problem / claim→claim map).
export const ReductionCreate = z.object({
  problemId: Id,
  from: z.string(),                            // source statement / problem ref
  to: z.string(),                              // target statement / problem ref
  direction: ReductionDirection,
  reference: Id.optional(),                    // Work id
  note: z.string().optional(),
}).openapi("ReductionCreate");
export const Reduction = ReductionCreate.extend({ id: Id, ...FrameMeta }).openapi("Reduction");

// A5 — opaque attachment for the deferred [R] formal layer (sheaf / cohomology /
// Galois / variance models). Content round-trips with a type tag + verification,
// even before the full categorical layer is implemented.
export const FormalModel = z.object({
  id: Id, ...FrameMeta,
  problemId: Id,
  modelType: z.enum([
    "presheaf", "spectral-sheaf", "cohomology", "galois-arithmetic",
    "variance-collapse", "solution-profile",
    // ADR-0003 (D4): an executable model (e.g. a MOSAIC discrete-event case);
    // payload carries the model source, trials carry its runs.
    "simulation",
    "other",
  ]),
  payload: z.unknown(),                        // opaque structured content
  status: z.enum(["Proved", "Framework", "Speculative"]),
  verification: z.string().optional(),         // e.g. CAS check
}).openapi("FormalModel");

// Frontier is DERIVED — read-only; no create schema by design. It is computed
// from (a) obstructions (Blocking → FR:DED on the constructions they block,
// Partial → FR:BLK), (b) trial outcomes (TO:PAR+residue → FR:PRM, TO:EXC →
// FR:DED, FM:EXE/FM:PRE → FR:RTY), and (c) constructions with no trial yet
// → FR:UNT. Writing it directly would violate that invariant.
export const FrontierEntry = z.object({
  strategy: z.string(),                        // construction or strategy ref
  status: FrontierStatus,
  basis: z.array(Id),                          // obstruction + trial ids that set it
  priority: z.number().int().min(1).max(5).nullable(),
  note: z.string().optional(),
}).openapi("FrontierEntry");

export const ResumptionCreate = z.object({
  problemId: Id,
  dead: z.array(z.string()),
  promising: z.array(z.string()),
  untried: z.array(z.string()),
  nextAction: z.string(),
  doNotRepeat: z.array(z.string()),
}).openapi("ResumptionCreate");
export const Resumption = ResumptionCreate.extend({ id: Id, createdAt: Timestamp, updatedAt: Timestamp.optional() }).openapi("Resumption");

// Obstruction (ADA) output that isn't a dispute lands here.
export const LimitationCreate = z.object({
  problemId: Id,
  statement: z.string().min(1),
  scope: InsightScope,
  fromTrialId: Id.optional(),
}).openapi("LimitationCreate");
export const Limitation = LimitationCreate.extend({ id: Id, createdAt: Timestamp, updatedAt: Timestamp.optional() }).openapi("Limitation");

// ═══════════════════════════════════════════════════════════════════════════
// METHOD-SIDE ENTITIES (B1–B5) — absorb a SPARC attack session.
// The Substrate side records what is KNOWN; these record how it is ATTACKED:
// the forward plan, the clause/gate audit trail, and the structural scan.
// ═══════════════════════════════════════════════════════════════════════════

// ── shared enums ──────────────────────────────────────────────────────────────
export const ToolClass = z.enum([
  "TL:CAS", "TL:FV", "TL:LIT", "TL:SAT", "TL:STO",
]).openapi("ToolClass"); // CAS, formal-verify, literature, SAT/SMT, storage
export const Rank = z.enum(["HIGH", "MEDIUM", "LOW"]).openapi("Rank");
export const SLayer = z.enum([
  "S:O", "S:A", "S:R", "S:C", "S:I", "S:M",
]).openapi("SLayer"); // ontology, axioms, representation, constraints, invariants, meta
export const CompositionPattern = z.enum([
  "CP-1", "CP-2", "CP-3", "CP-4", "CP-5", "CP-6",
]).openapi("CompositionPattern");
export const FormalizationLevel = z.enum([
  "FL-0", "FL-1", "FL-2", "FL-3", "FL-4",
]).openapi("FormalizationLevel");
export const TerminationReason = z.enum([
  "TM-1", "TM-2", "TM-3", "TM-4", "TM-5", "TM-6",
]).openapi("TerminationReason");
export const BoundaryFactKind = z.enum([
  "KNOWN", "OPEN", "MISCONCEPTION", "THEOREM",
]).openapi("BoundaryFactKind");

// ── B2 — Clause + ClauseStatusUpdate (back the verdict/confidence derivation) ─
export const ClauseCreate = z.object({
  problemId: Id,
  claimId: Id.optional(),
  type: ClauseType,
  statement: z.string().min(1),
  status: ClauseStatus.default("CS:UCK"),
  verdictCritical: z.boolean(),
  evidence: EvidenceType.optional(),
  note: z.string().optional(),
}).openapi("ClauseCreate");
export const Clause = ClauseCreate.extend({ id: Id, ...FrameMeta }).openapi("Clause");

export const ClauseStatusUpdate = z.object({
  id: Id,
  clauseId: Id,
  status: ClauseStatus,
  evidence: EvidenceType.optional(),
  toolRef: z.string().optional(),       // the GateRecord / tool call that moved it
  at: Timestamp,
}).openapi("ClauseStatusUpdate");

// Confidence the vocabulary §4.3 promised, now backed by data:
// fraction of verdict-critical clauses that are CS:SAT. Any CS:VIO ⇒ V:SOL void.
export function frameConfidenceFromClauses(
  clauses: { status: z.infer<typeof ClauseStatus>; verdictCritical: boolean }[],
): { confidence: number; solInvalidated: boolean; critical: number; satisfied: number } {
  const crit = clauses.filter(c => c.verdictCritical);
  const sat = crit.filter(c => c.status === "CS:SAT").length;
  return {
    confidence: crit.length ? sat / crit.length : 0,
    solInvalidated: crit.some(c => c.status === "CS:VIO"),
    critical: crit.length,
    satisfied: sat,
  };
}

// ── B3 — GateRecord (the Verification Law as an audit trail) ──────────────────
export const GateRecord = z.object({
  id: Id, ...FrameMeta,
  problemId: Id,
  sessionId: Id.optional(),
  // Verification phase-checkpoint, orthogonal to `tool` (see frame-vocabulary §B3):
  // GT-1 literature · GT-2 computation · GT-3 verification (pre-V:SOL) ·
  // GT-4 reference · GT-5 persistence. `gate` = which checkpoint; `tool` = which
  // instrument — independent axes (e.g. GT-2 fires via TL:CAS or TL:SAT). Never
  // derive `gate` from `tool`.
  gate: z.enum(["GT-1", "GT-2", "GT-3", "GT-4", "GT-5"]),
  tool: ToolClass,
  query: z.string(),
  result: z.string(),
  producesEvidence: EvidenceType,
}).openapi("GateRecord");

// ── B4 — StructuralScan (the BCP operator scan, persisted) ────────────────────
export const Diagnostic = z.object({
  question: z.string(), answer: z.string(), affirmative: z.boolean(),
}).openapi("Diagnostic");
export const OperatorAssessment = z.object({
  operator: BreakthroughOperator,
  targetLayer: SLayer,
  diagnostics: z.array(Diagnostic),
  affirmativeCount: z.number().int().nonnegative(),
  rank: Rank,
  reasoning: z.string(),
}).openapi("OperatorAssessment");
export const RankedCandidate = z.object({
  order: z.number().int().positive(),
  directionId: z.string(),
  label: z.string(),
  primaryOperator: BreakthroughOperator,
  supportingOperators: z.array(z.union([BreakthroughOperator, DecompositionRule])).default([]),
  compositionPattern: CompositionPattern.optional(),
  affirmativeCount: z.number().int().nonnegative(),
  rank: Rank,
  reasoning: z.string(),
}).openapi("RankedCandidate");
export const STupleLayer = z.object({
  layer: SLayer, name: z.string(), content: z.string(), status: QualityStatus,
}).openapi("STupleLayer");
export const StructuralScanCreate = z.object({
  problemId: Id,
  sessionId: Id.optional(),
  sTuple: z.array(STupleLayer),
  operatorAssessments: z.array(OperatorAssessment),
  gboAnalysis: z.array(z.object({
    operator: z.string(), result: z.string(), status: QualityStatus,
  })).default([]),
  rankedCandidates: z.array(RankedCandidate),
}).openapi("StructuralScanCreate");
export const StructuralScan = StructuralScanCreate.extend({ id: Id, ...FrameMeta }).openapi("StructuralScan");

// ── B6 — BreakthroughClassification (BCP-VOCAB §6.3; classifies an attack) ─────
// Retrospective classification of an executed attack (Trial) by the structural
// move it embodied. Reuses StructuralScan's Diagnostic/SLayer/operator vocab; the
// gating rules (breakthroughClassificationErrors) are enforced at the write layer.
export const ClassificationAssignment = z.object({
  operator: BreakthroughOperator,         // SBO for primary/secondary; GBO for generative (CL-6)
  status: AssignmentStatus,
  layer: SLayer.optional(),               // the S layer this assignment targets (n/a for generative)
  affirmativeCount: z.number().int().nonnegative().optional(),
  diagnostics: z.array(Diagnostic).default([]),
}).openapi("ClassificationAssignment");
export const MbcCheck = z.object({
  "MBC-1": z.boolean(), "MBC-2": z.boolean(), "MBC-3": z.boolean(), "MBC-4": z.boolean(),
}).openapi("MbcCheck");
export const ReclassificationEntry = z.object({
  date: z.string(), fromPrimary: z.string().optional(), toPrimary: z.string(), reason: z.string(),
}).openapi("ReclassificationEntry"); // AX-B7: corrections are new entries, never edits
export const BreakthroughClassificationCreate = z.object({
  problemId: Id,
  trialId: Id,                            // THE ATTACK being classified
  constructionId: Id.optional(),
  sessionId: Id.optional(),
  classificationLabel: ClassificationLabel.optional(),  // record-level disposition; omitted for a determined negative example
  primary: ClassificationAssignment.optional(),   // required only for a qualifying breakthrough
  secondary: z.array(ClassificationAssignment).default([]),
  generative: z.array(ClassificationAssignment).default([]),
  compositionPattern: CompositionPattern.optional(),
  mbcCheck: MbcCheck.optional(),          // required unless CL:UNC
  qualifies: z.boolean().optional(),      // derived = MBC-1..4 conjunction
  nqCode: NqCode.optional(),              // required iff !qualifies
  disputed: z.boolean().default(false),
  disputedAlternatives: z.array(z.string()).default([]),
  changelog: z.array(ReclassificationEntry).default([]),
  ref: z.string().optional(),             // primary source for a VRF assignment
}).openapi("BreakthroughClassificationCreate");
export const BreakthroughClassification = BreakthroughClassificationCreate
  .extend({ id: Id, ...FrameMeta })
  .openapi("BreakthroughClassification");

// ── B1 — ProposedTrial (the forward plan; mirror of TRAIL's executed Trial) ───
export const ProposedTrialCreate = z.object({
  problemId: Id,
  sessionId: Id.optional(),
  directionId: z.string(),
  label: z.string(),
  strategyType: StrategyType,
  basis: z.enum(["SB:TXT", "SB:LIT", "SB:DRV", "SB:HEU", "SB:ELM", "SB:CNT", "SB:EXT"]),
  novelty: Novelty,
  operator: AnyOperator,                // breakthrough (SBO/GBO) or decomposition (LDR/GEN)
  compositionPattern: CompositionPattern.optional(),
  targetClauses: z.array(Id).default([]),
  prerequisites: z.array(z.string()).default([]),
  plannedSteps: z.array(z.string()),
  toolNeeds: z.array(ToolClass).default([]),
  expectedLeverage: z.string(),
  risk: z.string(),
  frontier: FrontierStatus,            // typically FR:UNT / FR:VIA / FR:PRM
  dependsOn: z.array(Id).default([]),
  rank: z.number().int().optional(),   // position in a ranked attack queue
  successCriterion: z.string().optional(),   // the acceptance test for this plan step
  predictedFailureMode: z.object({     // the failure this plan would hit if it fails
    code: FailureModeCode, fault: Fault.optional(), detail: z.string().optional(),
  }).optional(),
}).openapi("ProposedTrialCreate");
export const ProposedTrial = ProposedTrialCreate.extend({ id: Id, ...FrameMeta }).openapi("ProposedTrial");

// A StatusCorrection is a structured frontier patch (e.g. splitting a direction,
// retiring a stale label). It is referenced by id in a frontier entry's basis,
// so corrections are auditable rather than buried in prose.
export const StatusCorrectionCreate = z.object({
  problemId: Id,
  statement: z.string().min(1),
  reason: z.string().optional(),
  oldStatus: z.record(z.string(), z.string()).optional(),  // {direction: FR:*}
  newStatus: z.record(z.string(), z.string()).optional(),
  oldLabel: z.string().optional(),
  newLabel: z.string().optional(),
}).openapi("StatusCorrectionCreate");
export const StatusCorrection = StatusCorrectionCreate.extend({ id: Id, ...FrameMeta }).openapi("StatusCorrection");

// ── B5 — Session container (one attack run) + resource limits ─────────────────
export const ResourceLimit = z.object({
  dimension: z.string(), threshold: z.string(),
}).openapi("ResourceLimit");
export const SessionCreate = z.object({
  problemId: Id,
  agentId: Id,
  formalizationLevel: FormalizationLevel,
  toolsAvailable: z.array(ToolClass).default([]),
  toolsUnavailable: z.array(ToolClass).default([]),
  resourceLimits: z.array(ResourceLimit).default([]),
  startedAt: Timestamp,
  // Loop-4 outputs (verdict + the change condition that would move it):
  verdict: ProblemVerdict.optional(),
  confidence: z.number().min(0).max(1).optional(),
  changeCondition: z.string().optional(),
  terminationReason: TerminationReason.optional(),
  resumptionId: Id.optional(),
}).openapi("SessionCreate");
export const Session = SessionCreate.extend({ id: Id, ...FrameMeta }).openapi("Session");

// ═══════════════════════════════════════════════════════════════════════════
// ROOT ENTITIES + ENFORCED INVARIANTS (C1, C2, C5)
// Temporal/audit fields (createdAt, updatedAt, audit log) are supplied by the
// Substrate storage layer; the contracts below carry only domain fields.
// ═══════════════════════════════════════════════════════════════════════════

// C1 — the graph roots every *Id points at.
export const Agent = z.object({
  id: Id, ...FrameMeta,
  kind: z.enum(["human", "ai", "tool", "system"]),
  name: z.string(),
  model: z.string().optional(),     // for ai agents
}).openapi("Agent");

// A cited source. peerReview distinguishes an established result from a preprint
// or database — the Verification Law forbids treating a preprint as settled.
export const Work = z.object({
  id: Id, ...FrameMeta,
  kind: z.string(),                 // journal-article, preprint, database, synthesis, web…
  title: z.string(),
  authorsFreeText: z.array(z.string()).default([]),
  year: z.number().int().optional(),
  venue: z.string().optional(),
  doi: z.string().optional(),
  url: z.string().optional(),
  peerReview: z.enum(["peer-reviewed", "preprint", "unpublished", "database", "synthesis"]).optional(),
}).openapi("Work");

// ── Living monitor (E1): a watch condition is a standing trigger — "if X is
// observed, the frontier/verdict/fact changes". An Observation fires it. This
// makes an instance track the world instead of being a snapshot. ──────────────
export const WatchTriggerKind = z.enum([
  "object-found", "object-excluded", "frontier-advance", "peer-review",
  "new-construction", "other",
]).openapi("WatchTriggerKind");
export const WatchEffect = z.enum([
  "solves-problem", "unblocks-direction", "excludes-direction",
  "advances-frontier", "confirms-fact", "refutes-fact",
]).openapi("WatchEffect");
export const WatchStatus = z.enum(["pending", "triggered", "dismissed"]).openapi("WatchStatus");

export const WatchConditionCreate = z.object({
  problemId: Id,
  watching: z.string().min(1),          // the observable to monitor
  triggerKind: WatchTriggerKind,
  predicate: z.string().optional(),     // optional formal/LaTeX trigger
  effect: WatchEffect,
  affects: z.object({
    directionId: z.string().optional(),
    claimId: Id.optional(),
    factId: Id.optional(),
  }),
  resultingStatus: z.string().optional(),  // FR:* / V:* / "confirmed" per effect
  watchSources: z.array(z.string()).default([]),  // where to watch (people, arXiv, OEIS)
  status: WatchStatus.default("pending"),
  evidenceTypeWhenTriggered: EvidenceType.optional(),
}).openapi("WatchConditionCreate");
export const WatchCondition = WatchConditionCreate.extend({ id: Id, ...FrameMeta }).openapi("WatchCondition");

// An Observation fires a watch. It names the watch it satisfies (explicit, so
// firing is deterministic — no fragile text matching) and its evidence tier.
export const ObservationCreate = z.object({
  problemId: Id,
  watchId: Id,
  statement: z.string().min(1),
  evidenceType: EvidenceType,
  workId: Id.optional(),
  observedAt: Timestamp,
}).superRefine((v, ctx) => {
  // A claimed solution/exclusion must be tool-grade, not heuristic (Verification Law).
  if ((v.evidenceType === "E:HEU" || v.evidenceType === "E:NIL"))
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "an observation needs at least E:REF/E:CMP-grade evidence" });
}).openapi("ObservationCreate");
export const Observation = z.object({
  id: Id, ...FrameMeta, problemId: Id, watchId: Id, statement: z.string().min(1),
  evidenceType: EvidenceType, workId: Id.optional(), observedAt: Timestamp,
}).openapi("Observation");

export const ProblemCreate = z.object({
  title: z.string().min(1),
  domain: z.string(),
  target: z.string(),               // what is sought (e.g. "Hadamard matrix H(668)")
  statement: z.string(),            // the goal formula φ
  formalizationLevel: FormalizationLevel.optional(),
  context: z.unknown().optional(),  // numberTheory / complexity / problem tuple
  // Current verdict = the latest Session's verdict (see precedence note below).
  problemVerdict: ProblemVerdict.optional(),
  verdictConfidence: z.number().min(0).max(1).optional(),
  verdictBasis: z.string().optional(),
}).openapi("ProblemCreate");
export const Problem = ProblemCreate.extend({ id: Id, ...FrameMeta }).openapi("Problem");

// CONFIDENCE / VERDICT PRECEDENCE (C4 — single source of truth):
//   • frameConfidenceLevel(quality)      → a per-CLAIM display band only.
//   • frameConfidenceFromClauses(clauses)→ the NUMERIC confidence that governs
//     the PROBLEM verdict. This is authoritative for V:SOL.
//   • Session.verdict     = the verdict AS OF that run.
//   • Problem.problemVerdict = the CURRENT verdict (the most recent Session's).
// The two never disagree silently: a claim may show band "verified" while the
// problem confidence is < 1 because verdict-critical clauses remain unchecked.

// C2 — the Verification Law, as an executable check. A claim's quality must be
// backed by evidence of sufficient strength; text/heuristics alone never reach VRF.
const STRONG: ReadonlySet<string> = new Set(["E:PRF", "E:CMP", "E:ENM"]);
export function assertClaimEvidenceConsistency(
  claim: { qualityStatus: z.infer<typeof QualityStatus> },
  evidence: { evidenceType: z.infer<typeof EvidenceType> }[],
): string[] {
  const types = new Set(evidence.map(e => e.evidenceType));
  const errs: string[] = [];
  if (claim.qualityStatus === "VRF" &&
      !evidence.some(e => STRONG.has(e.evidenceType) || e.evidenceType === "E:REF")) {
    errs.push("VRF requires ≥1 evidence in {E:PRF,E:CMP,E:ENM,E:REF}");
  }
  if (claim.qualityStatus === "RFT" && !types.has("E:CTR")) {
    errs.push("RFT requires counter-evidence (E:CTR)");
  }
  if (claim.qualityStatus === "DRV" &&
      !evidence.some(e => e.evidenceType === "E:DRV" || STRONG.has(e.evidenceType))) {
    errs.push("DRV requires a derivation (E:DRV) or stronger");
  }
  return errs;
}

// C5 — the claim DAG must stay acyclic across implies/depends_on edges.
export function assertClaimDagAcyclic(
  rels: { fromClaimId: string; toClaimId: string; type: z.infer<typeof ClaimRelationshipType> }[],
): string[] {
  const adj = new Map<string, string[]>();
  for (const r of rels) {
    if (r.type === "implies" || r.type === "depends_on") {
      (adj.get(r.fromClaimId) ?? adj.set(r.fromClaimId, []).get(r.fromClaimId)!).push(r.toClaimId);
    }
  }
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>();
  const cycles: string[] = [];
  const dfs = (u: string): void => {
    color.set(u, GRAY);
    for (const v of adj.get(u) ?? []) {
      const c = color.get(v) ?? WHITE;
      if (c === GRAY) cycles.push(`cycle through ${u} → ${v}`);
      else if (c === WHITE) dfs(v);
    }
    color.set(u, BLACK);
  };
  for (const u of adj.keys()) if ((color.get(u) ?? WHITE) === WHITE) dfs(u);
  return cycles;
}

// D2 — transient states must be resolved before a session hands off. (VRF×CTD
// is legal but transient per vocabulary §1.2: a freshly-verified claim that is
// still contested must be settled — to VRF×ACT if the contest is resolved in
// its favour, or to RFT/SUP if not — before the boundary.)
const TRANSIENT: ReadonlySet<string> = new Set(["VRF|CTD"]);
export function assertStableAtSessionBoundary(
  claims: { id: string; qualityStatus: z.infer<typeof QualityStatus>;
            lifecyclePhase: z.infer<typeof LifecyclePhase> }[],
): string[] {
  return claims
    .filter(c => TRANSIENT.has(`${c.qualityStatus}|${c.lifecyclePhase}`))
    .map(c => `${c.id}: transient state (${c.qualityStatus}×${c.lifecyclePhase}) `
            + `may not cross a session boundary — resolve to VRF×ACT or RFT/SUP`);
}


export type TClaim = z.infer<typeof Claim>;
export type TTrial = z.infer<typeof Trial>;
export type TFrontierEntry = z.infer<typeof FrontierEntry>;
export type TResumption = z.infer<typeof Resumption>;
export type TObstruction = z.infer<typeof Obstruction>;
export type TConstruction = z.infer<typeof Construction>;
export type TReduction = z.infer<typeof Reduction>;
export type TClaimRelationship = z.infer<typeof ClaimRelationship>;
export type TFormalModel = z.infer<typeof FormalModel>;
export type TClause = z.infer<typeof Clause>;
export type TGateRecord = z.infer<typeof GateRecord>;
export type TStructuralScan = z.infer<typeof StructuralScan>;
export type TBreakthroughClassification = z.infer<typeof BreakthroughClassification>;
export type TProposedTrial = z.infer<typeof ProposedTrial>;
export type TSession = z.infer<typeof Session>;
export type TProblem = z.infer<typeof Problem>;
export type TAgent = z.infer<typeof Agent>;
export type TWork = z.infer<typeof Work>;
export type TWatchCondition = z.infer<typeof WatchCondition>;
export type TObservation = z.infer<typeof Observation>;
export type TStatusCorrection = z.infer<typeof StatusCorrection>;
export type TAnyOperator = z.infer<typeof AnyOperator>;

// ═══════════════════════════════════════════════════════════════════════════
// DRIZZLE MIGRATION NOTES (storage mirror — apply before the contract ships)
//
// claims:   + quality_status text NOT NULL DEFAULT 'ASR'
//           + lifecycle_phase text NOT NULL DEFAULT 'ACT'
//           lifecycle_status, confidence_level → drop as writable columns;
//             expose as generated/derived (computed in the read mapper).
//           CHECK: enforce isLegalClaimState() at the application layer.
// facts:    kind → 4-value enum; + epistemic_category text NULL.
// evidence: + evidence_type text NOT NULL.
// NEW:      trials, frontier_entries (materialized view or recomputed cache),
//           resumptions, limitations.
//           A1 obstructions (+ obstruction_blocks join to constructions),
//           A2 claim_relationships, A3 constructions, A4 reductions,
//           A5 formal_models (opaque [R] payloads).
//           frontier_entries is DERIVED from obstructions + trials +
//           constructions — never written via the API.
//           B1–B5 (Method side): proposed_trials, clauses + clause_status_updates,
//           gate_records, structural_scans (+ operator_assessments,
//           ranked_candidates), sessions (+ resource_limits). A completed trial
//           carries proposal_id → the proposed_trial it executed.
//           confidence is computed by frameConfidenceFromClauses() over the
//           verdict-critical clauses, never assigned.
// rename:   internal tag `new_model` → `frame_core`; "Problem Studio" → "FRAME Substrate".
// ═══════════════════════════════════════════════════════════════════════════
