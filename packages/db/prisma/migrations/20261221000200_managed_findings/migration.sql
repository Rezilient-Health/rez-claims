BEGIN;
CREATE TABLE local_schedule_steps (
 event_id uuid PRIMARY KEY REFERENCES audit_events(id),
 task_id uuid NOT NULL REFERENCES local_schedule_tasks(id),
 step text NOT NULL CHECK (step IN ('INSPECT','ACCEPT_GUIDANCE','DECLINE_GUIDANCE','MATCH_SETTLEMENT','REVERSE','STAGE_835')),
 original_key char(64),
 delta_cents bigint,
 document text,

 UNIQUE(original_key,step),
 CHECK ((step IN ('MATCH_SETTLEMENT','REVERSE','STAGE_835'))=(original_key IS NOT NULL)),
 CHECK ((step='STAGE_835')=(document IS NOT NULL)),
 CHECK ((step='REVERSE')=(delta_cents IS NOT NULL) AND (delta_cents IS NULL OR delta_cents<0))
);
CREATE TRIGGER preserve_schedule_steps BEFORE UPDATE OR DELETE ON local_schedule_steps
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
