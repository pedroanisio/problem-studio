// HUMAN-OWNED (src/application extension zone).
//
// Mechanized outbox event catalog — the document of record for every event
// name this backend can enqueue (doc-hygiene 2026-08-13, recommendation #3).
//
// Webhook consumers subscribe by event name; before this module the only way
// to learn the names was grepping `enqueueEvent(` call sites. The catalog is
// MECHANIZED the same way the vocabulary enums are:
//
//   • entity-grain events derive from the live entity registry (ENTITIES), so
//     a new entity's Created/Updated/Deleted events appear automatically;
//   • `<Entity>Transitioned` derives from the registry's `lifecycleAudit`
//     configs — the same config that makes the factory emit it;
//   • the literal (non-template) names live in STATIC_EVENTS below, and the
//     drift guard (test/unit/event-catalog.test.ts) scans the ACTUAL
//     `enqueueEvent` call sites in src/** and fails CI on any divergence, in
//     either direction. Add an emitter without cataloging it → red build.
//
// Served publicly at GET /frame/vocabulary (`events`).

import { ENTITIES } from "./crud/entities.js";

/** Literal (non-template) event names → one-line consumer-facing description. */
export const STATIC_EVENTS: Readonly<Record<string, string>> = {
  ApiCallUsageRecorded:
    "Usage: one authenticated CRUD API call completed (operation, entity, route, status, principal scope). Emitted per request.",
  DanglingAdvisoryReference:
    "Integrity: a write carried an ADVISORY reference to a row that does not exist; the write succeeded and the dangling link is reported for review.",
  ProblemVerdictChanged:
    "Domain: a problem's verdict moved (payload: problemId, previousVerdict, problemVerdict, verdictBasis, trigger ∈ clause-recompute | claim-recompute | sweep | patch | watch).",
  QuotationResolved:
    "Domain: a quotation was checked against the source its sourceLocator cites — doc-ray or scrapper (ADR-0005; payload: quotationId, problemId, system, ref, match, digest, gateRecordId).",
  LeaseAcquired:
    "Coordination: a session took (or extended) an ADVISORY work lease on a claim or direction so two agents do not duplicate an expensive search (ADR-0023). It authorizes nothing — the subject stays writable by anyone.",
  LeaseReleased:
    "Coordination: a session released its advisory lease, freeing the subject before expiry (ADR-0023).",
  ClaimConflictRaised:
    "A contradicts relationship was asserted: both claims are quarantined (unusable as premises) until the conflict is resolved (ADR-0014).",
  ClaimConflictResolved:
    "A conflict was resolved (scope-repair | supersession | refutation), recorded on the contradicts edge; quarantine lifts for claims with no other open conflict (ADR-0014).",
  DemoSessionStarted:
    "A guided-demo session was minted: a template workspace was cloned into a fresh, expiring demo tenant (ADR-0019).",
  UserRegistered:
    "A user self-registered (ADR-0018); a personal tenant was provisioned with an owner membership.",
  TenantModelConfigChanged:
    "A tenant admin changed one of the tenant's external service configs through the self-service surface.",
  ProblemsMerged:
    "Another problem's claims were merged in: union by content hash, provenance preserved, conflict candidates counted (ADR-0014).",
  ClaimDemoted:
    "Enumeration sweep demoted a claim (VRF/DRV → OPN): its depends_on justification reaches a refuted or superseded claim (ADR-0009).",
  SweepCompleted:
    "An enumeration sweep finished: counts of demotions, quotation re-verifications (matched/mismatched/unreachable), and the recording session if one was supplied (ADR-0009).",
  ReasoningExternalAttemptFailed:
    "Reasoning: an external service call (canonical extractor / OWL reasoner) failed; payload records the service and whether a fallback was used.",
  ReasoningExternalUsageRecorded:
    "Reasoning: an external service call completed; usage accounting for the reasoning layer.",
  SessionCommitted:
    "Workflow: a studio session was committed (POST /studios/:id/sessions).",
  TenantApiKeyIssued: "Tenancy: an API key was issued for a tenant.",
  TenantApiKeyRevoked: "Tenancy: a tenant API key was revoked.",
  TenantApiKeyRotated: "Tenancy: a tenant API key was rotated (payload names the predecessor).",
  TenantMembershipAdded: "Tenancy: a membership was added to a tenant.",
  TenantMembershipRemoved: "Tenancy: a membership was removed from a tenant.",
  TenantMembershipRoleChanged: "Tenancy: a membership's role changed.",
  TenantReactivated: "Tenancy: a suspended tenant was reactivated.",
  TenantRecoveryPolicyUpdated: "Tenancy: a tenant's backup/recovery policy was updated.",
  TenantSuspended: "Tenancy: a tenant was suspended.",
  WatchTriggered:
    "Domain: an observation fired its watch condition (payload: watchId, observationId, problemId, effect, evidenceType, applied[], rejected[]).",
};

/**
 * The full catalog: STATIC_EVENTS + the entity-template events the CRUD
 * factory emits (`<Entity>Created/Updated/Deleted` for every registry entity;
 * `<Entity>Transitioned` for entities with a lifecycle audit). Sorted by name.
 */
export function eventCatalog(): Record<string, string> {
  const out: Record<string, string> = { ...STATIC_EVENTS };
  for (const entity of ENTITIES) {
    out[`${entity.name}Created`] = `CRUD: a ${entity.name} row was created (payload: the created row).`;
    out[`${entity.name}Updated`] = `CRUD: a ${entity.name} row was updated (payload: the updated row).`;
    out[`${entity.name}Deleted`] = `CRUD: a ${entity.name} row was deleted (payload: { id }).`;
    if (entity.lifecycleAudit) {
      out[`${entity.name}Transitioned`] =
        `Lifecycle: a ${entity.name}'s audited ${entity.lifecycleAudit.stateField} transitioned ` +
        "(payload: previousState, newState, changedByAgentId, reason).";
    }
  }
  cachedCatalog ??= Object.fromEntries(
    Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  return cachedCatalog;
}

// ENTITIES and STATIC_EVENTS are frozen after module load, so the catalog is
// computed once; it used to sit, rebuilt per request, on the public vocabulary route.
let cachedCatalog: Record<string, string> | undefined;
