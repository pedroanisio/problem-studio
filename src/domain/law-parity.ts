// The three-way parity rules — ADR-0028 (A7).
//
// A1 made the laws data. A2 gave them counters, A4 detectors, A3 an audit path.
// Nothing checked that a law had all of them. A gate added tomorrow with no
// detector is invisible to reconciliation; one with no metric is invisible to
// `/metrics`; one that mutates state outside A3's helper is invisible to the
// audit log. Every one of those is a silent hole of exactly the kind this plan
// exists to remove, and every one is trivially avoidable at build time.
//
// **These are PURE FUNCTIONS over a registry, not assertions in a test.** That
// is the whole design: a static check that cannot fail is the characteristic
// failure mode of static checks — it passes forever, including through the
// regression it was written to catch. Because the rules are a function, the test
// suite runs them against deliberately broken registries and proves each rule
// bites before trusting the one that says the real registry is sound.
//
// **The exclusion lists are as much the deliverable as the checks.** A law
// without a detector is fine — nine of them are — but it must be DECLARED with a
// reason. A silent gap and a declared one are different artifacts: the first is
// a bug nobody has noticed, the second is a decision somebody made and can be
// argued with. This is the `EXCLUDED_OPERATIONS` idiom from the MCP surface,
// applied to the laws.

import { LAW_REGISTRY, type Law, type LawId } from "./laws.js";

/**
 * Laws no detector decides, each with the reason it cannot be decided from the
 * stored record alone.
 *
 * Checked in BOTH directions: a law here that has since gained a detector is a
 * stale claim about the system, and would mask the next real gap.
 */
export const UNDETECTED_LAWS: Readonly<Partial<Record<LawId, string>>> = {
  "VISION:merge": "A merge is an EVENT, not a state. Once two problems are merged the record shows "
    + "the result; nothing distinguishes a legal union from an illegal one after the fact, so there "
    + "is no divergence to derive. The gate at write time is the only place this is decidable.",
  "ADR-0003:claim-transition-matrix":
    "Governs a TRANSITION, not a state. Whether VRF→OPN was legal depends on how the claim got "
    + "there, and the audit log records transitions only from ADR-0026 onward — deriving legality "
    + "for older claims would mean inventing the history it needs. A detector over the audit log "
    + "becomes possible once every mutation has a row; that is a post-A3 opportunity, not a gap here.",
  "ADR-0003:claim-state-legality":
    "Already held by a DATABASE CONSTRAINT (claims_legal_frame_state), which is a logically exact "
    + "translation of isLegalClaimState. A detector could only ever report what the constraint "
    + "already made impossible to store, so it would be pure ceremony — and reporting zero over a "
    + "state that cannot exist is the kind of hollow reassurance this plan removes.",
  "ADR-0003:transition-provenance":
    "Governs a TRANSITION and is enforced at the moment of writing: an authored state change "
    + "without changedByAgentId is refused. After the fact the row simply exists; there is no "
    + "residue in the claim that says whether its provenance was declared.",
  "ADR-0008:grounded-obstruction-triage":
    "Decidable in principle, but from obstruction and defeat rows the conformance derivation does "
    + "not load. Adding it means widening the record the derivation reads, which is real work with "
    + "real false-positive risk — declared as not-done rather than half-done.",
  "ADR-0011:falsifier-admission":
    "Syntactic vacuity is checked at admission, and the general case is undecidable — the ADR says "
    + "so. A detector would re-run the same syntactic check over rows that already passed it, which "
    + "reports nothing new, or attempt the undecidable half, which invents findings.",
  "FRAME:problem-verdict":
    "Derived on read by recomputeProblemVerdict rather than stored independently, so stored state "
    + "cannot disagree with the record — the read IS the derivation. Partially held by "
    + "problems_solved_requires_full_confidence besides.",
  "FRAME:session-boundary":
    "Governs an EVENT — closing a session — not a resting state. A transient VRF×CTD claim is legal "
    + "while the session is open, so there is no illegal state to find between boundaries.",
  "reference-policy:STRICT":
    "Held by real FOREIGN KEY constraints on every STRICT reference. The database makes a dangling "
    + "reference unstorable, so a detector would report zero over something that cannot exist.",
};

/**
 * Files that mutate a claim's epistemic state WITHOUT routing through
 * `recordSystemClaimMutation`, each with the reason that is correct.
 *
 * Checked in both directions, like the law exclusions: an exemption for a file
 * that no longer mutates epistemic state would silently license the next
 * mutation added to it.
 */
export const AUDIT_EXEMPT_MUTATORS: Readonly<Record<string, string>> = {
  "src/application/crud/factory.ts":
    "The AUTHORED path. `applyUpdate` writes its own claimAuditLog row on the lifecycle axis with a "
    + "real changedByAgentId, which is the agent-authored equivalent of the system helper — routing "
    + "it through `recordSystemClaimMutation` would stamp a systemActor on a change a person made, "
    + "the exact confusion ADR-0026 rejected a sentinel agent to avoid.",
  // NOTE ON THIS LIST'S SIZE: it is two entries, and it shrank during A7.
  // `src/application/reasoning/routes.ts` was exempted on the assumption that it
  // mutated claim state; it writes canonical-triple fields (subject/predicate/
  // object) and nothing epistemic, so the exemption was a claim about the system
  // that was never true. The reverse-direction check is what found it.
  "src/application/dedup-review.ts":
    "Authored supersession: a reviewer resolves a duplicate and the row records reviewedByAgentId. "
    + "It writes claimAuditLog directly on the lifecycle axis, so the mutation is audited — just not "
    + "through the system helper, which is for changes with no author.",
};

/**
 * The columns that carry a claim's epistemic standing.
 *
 * `quarantined` is here because ADR-0014 makes a quarantined claim UNUSABLE AS A
 * PREMISE — that is a fact about the claim, not a flag. `dirty`/`dirtiedAt` are
 * review bookkeeping: the sweep clears them problem-wide every run, and auditing
 * that would drown the events worth reading.
 */
export const EPISTEMIC_COLUMNS = ["qualityStatus", "lifecycleStatus", "quarantined"] as const;

const METRIC_LABEL = /^[a-z0-9_]+$/;
/** Long enough that "not yet" cannot pass as a decision. */
const MIN_RATIONALE = 60;

/**
 * Every way the registry is half-wired, as human-readable strings.
 *
 * Returns `[]` for a sound registry. Takes the registry as an argument rather
 * than reading the module-level one so the suite can prove each rule bites.
 */
export function lawParityViolations(
  registry: Readonly<Record<string, Law>>,
  undetected: Readonly<Record<string, string>>,
): string[] {
  const violations: string[] = [];
  const ids = Object.keys(registry);
  const metrics = new Map<string, string[]>();

  for (const id of ids) {
    const law = registry[id];

    if (law.enforcedBy.trim().length === 0) {
      violations.push(`${id}: no gate — \`enforcedBy\` is empty, so nothing enforces this law on write.`);
    }

    if (!Array.isArray(law.rules) || law.rules.length === 0) {
      violations.push(`${id}: declares no rule ids, so a refusal under it cannot be branched on.`);
    }

    if (!METRIC_LABEL.test(law.metric ?? "")) {
      violations.push(
        `${id}: no usable metric — '${law.metric}' is not a safe Prometheus label value, so refusals `
          + `under this law cannot be counted.`,
      );
    } else {
      metrics.set(law.metric, [...(metrics.get(law.metric) ?? []), id]);
    }

    const reason = undetected[id];
    if (law.detector === null && reason === undefined) {
      violations.push(
        `${id}: no detector and no declared exclusion. A law nothing checks may be fine — nine are — `
          + `but it has to be DECLARED in UNDETECTED_LAWS with a reason. Silence is not a decision.`,
      );
    }
    if (law.detector === null && reason !== undefined && reason.length < MIN_RATIONALE) {
      violations.push(
        `${id}: the exclusion rationale is too thin to be a decision — say why this law is not `
          + `decidable from the stored record.`,
      );
    }
    if (law.detector !== null && reason !== undefined) {
      violations.push(
        `${id}: stale exclusion — it now has a detector (${law.detector}) but is still listed in `
          + `UNDETECTED_LAWS. A stale exclusion would mask the next real gap.`,
      );
    }
  }

  for (const [metric, owners] of metrics) {
    if (owners.length > 1) {
      violations.push(
        `metric '${metric}' is not unique — ${owners.join(", ")} share it, so their counters collide `
          + `and neither law's refusal rate can be read.`,
      );
    }
  }

  return violations.sort();
}

/**
 * Every file that writes a claim's epistemic state without the audit helper.
 *
 * Deliberately a crude textual scan rather than an AST walk: it must catch a
 * mutation written in a way nobody anticipated, and the cost of a false positive
 * is one line in the exemption map with a reason attached — which is the
 * artifact this step wants anyway.
 */
export function auditParityViolations(files: ReadonlyArray<{ path: string; text: string }>): string[] {
  const violations: string[] = [];
  const columns = EPISTEMIC_COLUMNS.join("|");
  // `.set({ … qualityStatus … })` — the shape every drizzle update takes here.
  const mutates = new RegExp(String.raw`\.set\(\s*\{[^}]*\b(${columns})\b`, "s");

  for (const file of files) {
    if (!mutates.test(file.text)) continue;
    if (file.text.includes("recordSystemClaimMutation")) continue;
    const normalized = file.path.replaceAll("\\", "/");
    if (AUDIT_EXEMPT_MUTATORS[normalized] !== undefined) continue;
    violations.push(
      `${normalized}: mutates a claim's epistemic state (${EPISTEMIC_COLUMNS.join(" or ")}) without `
        + `calling recordSystemClaimMutation, and is not in AUDIT_EXEMPT_MUTATORS. A system-derived `
        + `change with no audit row is the hole ADR-0026 closed for the sweep; do not reopen it `
        + `somewhere else.`,
    );
  }

  return violations.sort();
}

/** The real registry's verdict, for callers that do not want to pass it in. */
export function currentLawParityViolations(): string[] {
  return lawParityViolations(LAW_REGISTRY, UNDETECTED_LAWS as Record<string, string>);
}
