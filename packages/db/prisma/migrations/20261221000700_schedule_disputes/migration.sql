BEGIN;
CREATE TABLE local_dispute_events (
 event_id uuid PRIMARY KEY REFERENCES audit_events(id),
 request_id uuid NOT NULL REFERENCES local_schedule_reviews(task_id),
 task_id uuid NOT NULL REFERENCES local_schedule_tasks(id),
 sequence integer NOT NULL CHECK(sequence>0),
 decision text NOT NULL CHECK(decision IN ('OPEN','ESCALATE','NO_CHANGE')),
 reference text NOT NULL CHECK(reference ~ '^SYN-[A-Z0-9]{4,24}$'),
 reason text CHECK(reason IN ('RATE','CODING','PAYMENT','REMITTANCE')),
 amount bigint CHECK(amount BETWEEN 0 AND 99999999999),
 deadline date,
 CHECK ((decision='OPEN')=(sequence=1)),
 CHECK ((sequence=1)=(reason IS NOT NULL) AND (sequence=1)=(amount IS NOT NULL) AND (sequence=1)=(deadline IS NOT NULL)),
 UNIQUE(request_id,sequence),
 UNIQUE(request_id,decision),
 UNIQUE(request_id,reference)
);
CREATE TRIGGER preserve_dispute_events BEFORE UPDATE OR DELETE ON local_dispute_events
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
