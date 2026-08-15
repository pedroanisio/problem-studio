-- ADR-0029 (A9): database backstops for the evidence-existence half of C2.
--
-- A8 proved the detector catches a bypass. Catching is not preventing: the
-- illegal row is written, lives in the ledger, and is reported as fact until
-- somebody runs reconciliation. For the rules a database can hold on its own,
-- that window should not exist.
--
-- ── STRICTLY WEAKER THAN THE APPLICATION GATE, AND THAT IS THE DESIGN ───────
--
-- These check EXISTENCE — is there any admissible supporting evidence at all —
-- and nothing else. Not the evidence GRADE (E:PRF vs E:HEU), not the strength
-- floor, not the verification record. Reimplementing that grammar in PL/pgSQL
-- would create a second authority on what counts as evidence, and the two would
-- drift: the same risk (R-2) the conformance derivation avoids by calling the
-- gate's own predicates, except here the drift would be invisible to TypeScript.
--
-- Precedent: `claims_problem_canonical_hash_uniq`, which crud/factory.ts calls
-- "the backstop in real Postgres" while doing the richer check itself.
--
-- ── WHY DEFERRABLE INITIALLY DEFERRED ───────────────────────────────────────
--
-- Every legitimate writer creates the claim BEFORE its evidence. The demo cloner
-- does it by FK order (claims is a parent of evidence, so it must); the API does
-- it across separate requests. A trigger firing per statement would refuse the
-- honest path and admit nothing, so the constraint is deferred to COMMIT, where
-- it sees the transaction's final state.
--
-- That is also the semantically correct reading: the law is about the state of
-- the ledger, not the order of the statements that produced it.
--
-- ── DECISION I2: EXISTING DEPLOYMENTS ───────────────────────────────────────
--
-- The check fires only when quality_status is BECOMING one of the gated values:
-- on INSERT, or on an UPDATE where the status actually changes. So:
--
--   * a deployment holding legacy unsupported rows is not blocked from touching
--     them (the sweep's dirty-marking, an updated_at stamp, a tenant backfill);
--   * a CORRECTION is never blocked, because OPN needs no evidence;
--   * nothing can NEWLY become unsupported.
--
-- Existing data is therefore grandfathered by construction and no operator
-- toggle is needed. Run reconciliation to find the legacy rows and enforce to
-- clear them; the triggers neither help nor hinder that, and never blocked it.

CREATE OR REPLACE FUNCTION frame_claim_evidence_backstop() RETURNS trigger AS $$
DECLARE
  has_support boolean;
  has_contrary boolean;
BEGIN
  -- Only when the status is BECOMING gated. On UPDATE, an unchanged status is
  -- left alone so legacy rows stay writable (decision I2, above).
  IF TG_OP = 'UPDATE' AND NEW."quality_status" IS NOT DISTINCT FROM OLD."quality_status" THEN
    RETURN NULL;
  END IF;

  IF NEW."quality_status" IN ('VRF', 'DRV') THEN
    SELECT EXISTS (
      SELECT 1 FROM "evidence" e
      WHERE e."claim_id" = NEW."id"
        AND e."supports" IS TRUE
        AND e."lifecycle" <> 'voided'
    ) INTO has_support;
    IF NOT has_support THEN
      RAISE EXCEPTION
        'claim_requires_supporting_evidence: % may not be % without at least one non-voided supporting evidence row (ADR-0029 backstop; the application additionally checks grade, strength and the verification record)',
        NEW."id", NEW."quality_status"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."quality_status" = 'RFT' THEN
    SELECT EXISTS (
      SELECT 1 FROM "evidence" e
      WHERE e."claim_id" = NEW."id"
        AND e."supports" IS FALSE
        AND e."lifecycle" <> 'voided'
    ) INTO has_contrary;
    IF NOT has_contrary THEN
      RAISE EXCEPTION
        'claim_requires_contrary_evidence: % may not be RFT without at least one non-voided contrary evidence row (ADR-0029 backstop; the application additionally requires E:CTR specifically)',
        NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

DROP TRIGGER IF EXISTS "claims_evidence_backstop" ON "claims";--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "claims_evidence_backstop"
  AFTER INSERT OR UPDATE OF "quality_status" ON "claims"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION frame_claim_evidence_backstop();
