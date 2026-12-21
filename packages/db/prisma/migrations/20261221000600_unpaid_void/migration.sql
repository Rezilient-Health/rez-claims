BEGIN;
ALTER TABLE local_schedule_steps
 DROP CONSTRAINT local_schedule_steps_step_check,
 DROP CONSTRAINT local_schedule_steps_check,
 ADD CONSTRAINT local_schedule_steps_step_check CHECK
 (step IN ('INSPECT','ACCEPT_GUIDANCE','DECLINE_GUIDANCE','MATCH_SETTLEMENT','REVERSE','STAGE_835','VOID_UNPAID')),
 ADD CONSTRAINT local_schedule_steps_key_check CHECK
 ((step IN ('MATCH_SETTLEMENT','REVERSE','STAGE_835','VOID_UNPAID'))=(original_key IS NOT NULL));
CREATE UNIQUE INDEX one_void_per_original ON local_schedule_steps(original_key)
 WHERE step IN ('VOID_UNPAID','REVERSE');
COMMIT;
