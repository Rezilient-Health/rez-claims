BEGIN;
CREATE TABLE schedule_sources (
  schedule_id uuid PRIMARY KEY REFERENCES fee_schedules(id),
  event_id uuid UNIQUE NOT NULL REFERENCES audit_events(id),
  key_digest char(64) NOT NULL,
  proposal_digest char(64) NOT NULL,
  signature bytea NOT NULL CHECK (octet_length(signature)=64)
);
CREATE TRIGGER retain_schedule_source BEFORE UPDATE OR DELETE ON schedule_sources
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
-- Attested rows can change approval state but terms require a new revision.
CREATE FUNCTION protect_source_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME = 'fee_schedules' THEN
   IF EXISTS (SELECT 1 FROM schedule_sources WHERE schedule_id=OLD.id)
      AND (to_jsonb(NEW)-'status'-'signed_by') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'signed_by')
   THEN RAISE EXCEPTION 'immutable proposal'; END IF;
 ELSE
   IF TG_OP <> 'INSERT' AND EXISTS (SELECT 1 FROM schedule_sources WHERE schedule_id=OLD.schedule_id)
   THEN RAISE EXCEPTION 'immutable rate'; END IF;
   IF TG_OP <> 'DELETE' AND EXISTS (SELECT 1 FROM schedule_sources WHERE schedule_id=NEW.schedule_id)
   THEN RAISE EXCEPTION 'immutable rate'; END IF;
 END IF;
 IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_schedule_source BEFORE UPDATE ON fee_schedules
 FOR EACH ROW EXECUTE FUNCTION protect_source_terms();
CREATE TRIGGER protect_rate_source BEFORE INSERT OR UPDATE OR DELETE ON fee_schedule_entries
 FOR EACH ROW EXECUTE FUNCTION protect_source_terms();
COMMIT;
