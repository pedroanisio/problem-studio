-- ADR-0035: re-derive two stored values whose derivation changed.
--
-- No schema change. Two columns hold values the application DERIVES on every
-- write; the derivation moved, so rows written before it carry the old answer
-- and would keep reporting it until something rewrote them.
--
-- ── 1. claims.confidence_level ──────────────────────────────────────────────
--
-- `frameConfidenceLevel` mapped RCL and ASR to 'high', above DRV ('moderate'),
-- although neither is admitted through an evidence gate. They now map to 'low'.
-- The CASE below is that function as of this migration; it is a one-time
-- backfill, not a second authority — the application derivation remains the
-- only one, and overwrites this column on every claim write.
--
-- ── 2. evidence.strength ────────────────────────────────────────────────────
--
-- An authored strength may no longer exceed the tier its evidence type
-- supports, and E:AUT's tier moved from 'checked' to 'cited'. Rows above their
-- type's tier are lowered TO the tier; a strength on a type with no tier
-- (E:HEU, E:NIL) is cleared. Nothing is raised. A claim whose declared
-- minStrength was met only by such a row is now below its floor, and the
-- conformance derivation (min-strength-not-met) reports it — which is the
-- point: that support was never what the row said it was.
--
-- ── How it runs ─────────────────────────────────────────────────────────────
--
-- RLS is FORCED on both tables (0022), so the backfill declares the policy's
-- operator role for its own transaction and clears it at the end.
--
-- `claims_stamp_write_path` (0048) restamps write_path on EVERY claim update.
-- Left on, this backfill would relabel every touched claim 'direct' and erase
-- the provenance of how it was actually written. The trigger is suspended for
-- the one UPDATE and re-enabled in the same transaction; a failure rolls both
-- back. confidence_level is a derived display column, not an authored write.
SELECT set_config('app.role', 'ops_admin', true);--> statement-breakpoint

ALTER TABLE "claims" DISABLE TRIGGER "claims_stamp_write_path";--> statement-breakpoint
UPDATE "claims"
SET "confidence_level" = (CASE "quality_status"
    WHEN 'VRF' THEN 'verified'
    WHEN 'DRV' THEN 'moderate'
    WHEN 'RCL' THEN 'low'
    WHEN 'ASR' THEN 'low'
    WHEN 'CNJ' THEN 'low'
    ELSE 'speculative'
  END)::"confidence_level"
WHERE "confidence_level" IS DISTINCT FROM (CASE "quality_status"
    WHEN 'VRF' THEN 'verified'
    WHEN 'DRV' THEN 'moderate'
    WHEN 'RCL' THEN 'low'
    WHEN 'ASR' THEN 'low'
    WHEN 'CNJ' THEN 'low'
    ELSE 'speculative'
  END)::"confidence_level";--> statement-breakpoint
ALTER TABLE "claims" ENABLE TRIGGER "claims_stamp_write_path";--> statement-breakpoint

WITH tiered AS (
  SELECT
    "id",
    (CASE "evidence_type"
      WHEN 'E:PRF' THEN 'witnessed' WHEN 'E:DRV' THEN 'witnessed'
      WHEN 'E:WIT' THEN 'witnessed' WHEN 'E:CTR' THEN 'witnessed'
      WHEN 'E:CMP' THEN 'checked'   WHEN 'E:ENM' THEN 'checked'
      WHEN 'E:COD' THEN 'checked'
      WHEN 'E:REF' THEN 'cited'     WHEN 'E:RCL' THEN 'cited'
      WHEN 'E:AUT' THEN 'cited'
      ELSE NULL
    END) AS "tier",
    (CASE "strength"::text
      WHEN 'witnessed' THEN 4 WHEN 'checked' THEN 3 WHEN 'measured' THEN 2 WHEN 'cited' THEN 1
    END) AS "rank"
  FROM "evidence"
  WHERE "strength" IS NOT NULL
)
UPDATE "evidence" AS e
SET "strength" = t."tier"::"evidence_strength"
FROM tiered AS t
WHERE e."id" = t."id"
  AND (
    t."tier" IS NULL
    OR t."rank" > (CASE t."tier" WHEN 'witnessed' THEN 4 WHEN 'checked' THEN 3 WHEN 'cited' THEN 1 END)
  );--> statement-breakpoint

SELECT set_config('app.role', '', true);
