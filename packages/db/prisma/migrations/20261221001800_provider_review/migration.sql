ALTER TABLE local_schedule_reviews DROP CONSTRAINT local_schedule_reviews_outcome_check,
  ADD CONSTRAINT local_schedule_reviews_outcome_check CHECK
  (outcome IN ('CONFIRM_COMPARISON','REQUEST_EVIDENCE','DISPUTE','SOURCE_CODING','INTERNAL_MAPPING','CONFIRM_PROVIDER'));
