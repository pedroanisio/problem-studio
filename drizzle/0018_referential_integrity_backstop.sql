ALTER TABLE "proposed_trials"
  ADD CONSTRAINT "proposed_trials_direction_fk"
  FOREIGN KEY ("problem_id", "direction_id")
  REFERENCES "directions" ("problem_id", "direction_id")
  ON DELETE RESTRICT;

ALTER TABLE "trials"
  ADD CONSTRAINT "trials_discharges_direction_fk"
  FOREIGN KEY ("problem_id", "discharges")
  REFERENCES "directions" ("problem_id", "direction_id")
  ON DELETE SET NULL;
