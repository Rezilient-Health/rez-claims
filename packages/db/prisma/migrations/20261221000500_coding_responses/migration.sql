BEGIN;
CREATE TABLE local_coding_events (
 event_id uuid PRIMARY KEY REFERENCES audit_events(id),
 request_id uuid NOT NULL REFERENCES local_schedule_reviews(task_id),
 task_id uuid NOT NULL REFERENCES local_schedule_tasks(id),
 sequence integer NOT NULL CHECK (sequence>0),
 result text NOT NULL CHECK(result IN ('INCOMPLETE','CORRECTION_REQUIRED','CODE_CONFIRMED','MAPPING_CONFIRMED','CLOSED')),
 reference text CHECK(reference ~ '^SYN-[A-Z0-9]{4,24}$'),
 received date,
 UNIQUE(request_id, sequence),
 UNIQUE(request_id, reference),
 CHECK ((result='CLOSED')=(reference IS NULL) AND (result='CLOSED')=(received IS NULL))
);
CREATE UNIQUE INDEX single_coding_closure ON local_coding_events(request_id) WHERE result='CLOSED';
CREATE TRIGGER preserve_coding_events BEFORE UPDATE OR DELETE ON local_coding_events
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
