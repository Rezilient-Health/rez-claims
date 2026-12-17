BEGIN;
ALTER TABLE local_batches ADD COLUMN problem TEXT CHECK(problem IN ('ARCHIVE_FAILED','WORKER_FAILED'));
ALTER TABLE local_documents ADD COLUMN failed_at TIMESTAMPTZ(3);
ALTER TABLE local_documents ADD CONSTRAINT local_document_delivery_consistency CHECK (failed_at IS NULL OR sent_at IS NULL);
COMMIT;
