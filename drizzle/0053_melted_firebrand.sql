-- ADR-0033: execution provenance.
--
-- FRAME-VISION §Preserve Everything That Matters commits to keeping "every
-- execution" and states the objective as preserving "not merely the conclusion,
-- but the PATH that produced the conclusion". Two joints of that path were
-- missing, and both are additive, nullable, and gate nothing.
--
--   evidence.trial_id  the execution that produced this evidence. `trial_artifacts`
--                      already bound an execution to its outputs and claims bound
--                      to evidence; nothing bound evidence to a run, so thirteen
--                      E:CMP rows behind one trial and thirteen hand-typed
--                      assertions were the same shape in the database.
--
--                      ON DELETE SET NULL, deliberately NOT cascade: evidence is
--                      the record that something was believed on a basis, and
--                      deleting the basis must not erase the belief. The row
--                      survives with an empty link and the sweep reports it as
--                      unlinked, which is the truth.
--
--   trials.canaries    the battery that validated the verifier. FRAME-VISION
--                      §Verifiers are claims too: "canaries in both directions —
--                      accept known-good inputs, reject known-bad ones". Nothing
--                      recorded one, so `checked` evidence was admitted on the
--                      strength of its TYPE LABEL — the grade asserts a KIND of
--                      work, never an INSTANCE of validated work.
--
-- Both are nullable and no existing row is touched. The vision's inheritance
-- rule (a battery-less verifier makes everything it proved `open`) is a GATE and
-- is deliberately not implemented here: shipping it before the field is
-- populated would make every trial ever recorded retroactively unsupported,
-- which is a migration disguised as a principle. Record, lint, then decide.

ALTER TABLE "evidence" ADD COLUMN "trial_id" text;--> statement-breakpoint
ALTER TABLE "trials" ADD COLUMN "canaries" jsonb;--> statement-breakpoint
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_trial_id_trials_id_fk" FOREIGN KEY ("trial_id") REFERENCES "public"."trials"("id") ON DELETE set null ON UPDATE no action;
