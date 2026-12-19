-- Preserve existing entries without inferring an author from the destination.
ALTER TABLE local_review_actions ADD COLUMN acting_role text
  CHECK (acting_role IN ('REVIEWER','PRICING','BENEFITS'));
