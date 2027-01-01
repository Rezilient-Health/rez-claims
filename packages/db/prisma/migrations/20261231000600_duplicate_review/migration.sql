ALTER TABLE local_exchange_referrals
  DROP CONSTRAINT local_exchange_referrals_stage_check,
  ADD COLUMN prior_claim uuid REFERENCES local_claims(id),
  ADD CONSTRAINT local_exchange_referrals_stage_check
    CHECK (stage IN ('OPERATIONS','INTEGRATION','REQUESTED','RECEIVED','LEAD','AUDIT_ADMIN','DUPLICATE_CONFIRMED')),
  ADD CONSTRAINT duplicate_review_evidence CHECK (
    (stage = 'DUPLICATE_CONFIRMED' AND issue = 'REJECTION' AND prior_claim IS NOT NULL AND prior_claim <> claim_id)
    OR (stage <> 'DUPLICATE_CONFIRMED' AND prior_claim IS NULL));
