BEGIN;
ALTER TABLE local_exchange_referrals
  DROP CONSTRAINT local_exchange_referrals_issue_check,
  ADD CONSTRAINT local_exchange_referrals_issue_check
    CHECK (issue IN ('SOURCE','INTAKE','ACCEPTANCE','APPROVAL','RESERVATION')),
  ADD CONSTRAINT internal_reservation_stage
    CHECK (issue <> 'RESERVATION' OR stage IN ('OPERATIONS','LEAD'));
COMMIT;
