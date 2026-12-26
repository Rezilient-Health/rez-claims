BEGIN;
-- The original proposal signature covers array order. Legacy rows need
-- authenticated replay because entry IDs alone cannot reconstruct that order.
CREATE TABLE schedule_source_orders (
  schedule_id uuid PRIMARY KEY REFERENCES schedule_sources(schedule_id),
  entry_ids text[] NOT NULL CHECK (cardinality(entry_ids) > 0)
);
CREATE TRIGGER retain_schedule_source_order BEFORE UPDATE OR DELETE ON schedule_source_orders
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
