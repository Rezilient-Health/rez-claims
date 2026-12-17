BEGIN;
-- Queue ordering is distinct from the first failure time shown to operators.
ALTER TABLE local_documents ADD COLUMN delivery_order timestamptz(6) NOT NULL DEFAULT now();
CREATE INDEX local_fresh_delivery ON local_documents(delivery_order,kind DESC,id)
 WHERE sent_at IS NULL AND failed_at IS NULL;
CREATE INDEX local_retry_delivery ON local_documents(delivery_order,kind DESC,id)
 WHERE sent_at IS NULL AND failed_at IS NOT NULL;
COMMIT;
