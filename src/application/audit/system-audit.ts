// System-derived mutation audit — ADR-0026 (A3).
//
// `claimAuditLog` recorded only AUTHORED transitions: `applyUpdate` writes a row
// when an agent moves a claim's lifecycle status, and dedup supersession and the
// reasoning routes each write their own. The sweep — which demotes a claim's
// QUALITY status from VRF to OPN, trusted knowledge losing its standing, the
// most consequential mutation this system performs — wrote a `gateRecords` row
// and an event and nothing else.
//
// So "who changed this claim?" was answerable for every change an agent made
// through the API, and unanswerable for every change the system made to itself.
// That is exactly backwards: an authored change has an author to ask; a derived
// one has only its trail.
//
// This module is the single door for the derived case. It exists as a function
// rather than as three inline INSERTs so that A7's parity guard has one call
// site to assert against: *every code path that mutates epistemic state routes
// through here*. An inline insert would satisfy the letter of the audit and
// silently drift from its shape.
//
// Two modelling decisions are load-bearing:
//
//   * **A system actor is not an agent.** `changedByAgentId` was NOT NULL, and
//     the easy fix — mint a sentinel `system` agent — was the wrong one: a
//     derived demotion would become indistinguishable from one that agent
//     authored, and the audit trail would be worse than empty, because it would
//     be confidently wrong. ADR-0003 says provenance is DECLARED, never
//     inferred. So `changedByAgentId` is nullable, `systemActor` names what
//     acted, and a database CHECK holds that exactly one of them is set.
//
//   * **The quality axis had no column.** The table was born on the lifecycle
//     axis (asserted/assumed/proven/refuted/superseded) and the sweep moves
//     quality (VRF/OPN). VRF→OPN was inexpressible here, which is very likely
//     why it was never recorded at all.

import { randomUUID } from "node:crypto";

import { claimAuditLog } from "../../generated/db/schema.js";
import { currentDb } from "../../generated/db.js";
import type { LawId } from "../../domain/laws.js";

/**
 * What acted, when nobody authored the change.
 *
 * A closed union rather than a free string: an actor nobody can enumerate is an
 * actor nobody can audit, and A6's state view groups by exactly these values.
 */
export type SystemActor = "sweep" | "reconcile" | "conflict";

interface SystemMutationBase {
  readonly claimId: string;
  readonly tenantId: string | null;
  /** What acted. Never an agent — see the module header. */
  readonly actor: SystemActor;
  /** A1's registry id: the rule that forced this mutation. */
  readonly law: LawId;
  /** Why, in terms an operator can act on without re-deriving it. */
  readonly reason: string;
  /** The evidence for the decision: causing claim ids, voided evidence ids, … */
  readonly metadata?: Record<string, unknown> | null;
  readonly changedAt: Date;
}

/**
 * Which axis moved, stated rather than inferred.
 *
 * A quarantine moves NEITHER the lifecycle nor the quality axis. Recording it on
 * either would be a lie about what changed, and a reader filtering for demotions
 * would find quarantines mixed in. The caller says which axis it touched, and
 * the row records only that one — the same discipline that stopped ADR-0026 from
 * mapping VRF→OPN onto a lifecycle status it does not correspond to.
 */
export type SystemClaimMutation = SystemMutationBase &
  (
    | {
        readonly axis: "quality";
        readonly previousQualityStatus: string | null;
        readonly newQualityStatus: string;
      }
    | {
        readonly axis: "quarantine";
        readonly previousQuarantined: boolean | null;
        readonly newQuarantined: boolean;
      }
  );

/**
 * Record one system-derived epistemic mutation.
 *
 * Writes on the caller's transaction (`currentDb()` resolves the ambient one),
 * so the audit row and the mutation it describes commit or roll back together.
 * An audit trail that can outlive a rolled-back change is a fiction, and one
 * that can be lost while the change commits is a hole — the same hole this
 * function exists to close.
 */
export async function recordSystemClaimMutation(
  mutation: SystemClaimMutation,
  db: { insert: (table: unknown) => { values: (row: unknown) => Promise<unknown> } } = currentDb() as never,
): Promise<void> {
  await db.insert(claimAuditLog).values({
    id: randomUUID(),
    tenantId: mutation.tenantId,
    claimId: mutation.claimId,
    // The lifecycle axis is untouched by a quality demotion. Leaving these null
    // is the honest record: this mutation did not move that axis.
    previousState: null,
    newState: null,
    previousQualityStatus: mutation.axis === "quality" ? mutation.previousQualityStatus : null,
    newQualityStatus: mutation.axis === "quality" ? mutation.newQualityStatus : null,
    previousQuarantined: mutation.axis === "quarantine" ? mutation.previousQuarantined : null,
    newQuarantined: mutation.axis === "quarantine" ? mutation.newQuarantined : null,
    changedByAgentId: null,
    systemActor: mutation.actor,
    law: mutation.law,
    changedAt: mutation.changedAt,
    reason: mutation.reason,
    metadata: mutation.metadata ?? null,
  });
}
