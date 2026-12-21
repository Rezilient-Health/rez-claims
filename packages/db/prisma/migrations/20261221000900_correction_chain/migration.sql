BEGIN;
CREATE TABLE local_correction_chains (
 event_id uuid PRIMARY KEY REFERENCES audit_events(id),
 authorization_id uuid UNIQUE NOT NULL REFERENCES local_dispute_events(event_id),
 chain jsonb NOT NULL
);
CREATE TABLE local_correction_controls (
 event_id uuid NOT NULL REFERENCES local_correction_chains(event_id),
 scope_key char(64) PRIMARY KEY
);
CREATE TRIGGER preserve_correction_chains BEFORE UPDATE OR DELETE ON local_correction_chains
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_correction_controls BEFORE UPDATE OR DELETE ON local_correction_controls
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
