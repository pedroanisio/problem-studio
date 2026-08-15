-- ADR-0028 (A7): the QUARANTINE axis on the audit log.
--
-- Found by the audit-parity guard, which is the entire point of writing one.
-- ADR-0014 makes a quarantined claim UNUSABLE AS A PREMISE — a fact about the
-- claim's epistemic standing, not a flag — and THREE code paths were setting or
-- clearing it with no audit row at all:
--
--   * raiseConflict (crud/factory.ts) imposing it,
--   * resolveConflict (frame/conflicts.ts) lifting it,
--   * reconciliation's quarantine action, which this very plan shipped three
--     steps after ADR-0026 closed the identical hole for the sweep.
--
-- Quarantine moves NEITHER the lifecycle nor the quality axis, so recording it
-- on either would be a lie about what changed and would put quarantines in the
-- results of anyone filtering for demotions. It gets its own pair of columns,
-- for the same reason ADR-0026 refused to map VRF->OPN onto a lifecycle status
-- it does not correspond to.

ALTER TABLE "claim_audit_log" ADD COLUMN "previous_quarantined" boolean;--> statement-breakpoint
ALTER TABLE "claim_audit_log" ADD COLUMN "new_quarantined" boolean;--> statement-breakpoint

-- The transition CHECK has to admit a quarantine-only row, or the three paths
-- above cannot write the audit they were just given. Dropped and re-added
-- rather than edited: a CHECK cannot be altered in place.
--
-- NOT VALID again — every existing row satisfies the widened predicate by
-- construction (it is strictly weaker than the one it replaces), so there is
-- nothing to scan for.
ALTER TABLE "claim_audit_log" DROP CONSTRAINT IF EXISTS "claim_audit_log_records_a_transition";--> statement-breakpoint
ALTER TABLE "claim_audit_log"
  ADD CONSTRAINT "claim_audit_log_records_a_transition"
  CHECK (
    "new_state" IS NOT NULL
    OR "new_quality_status" IS NOT NULL
    OR "new_quarantined" IS NOT NULL
  ) NOT VALID;
