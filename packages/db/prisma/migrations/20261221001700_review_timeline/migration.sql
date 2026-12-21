BEGIN;
-- Keep earlier events unlinked. Equal timestamps cannot prove employee attribution.
ALTER TABLE local_review_actions ADD COLUMN audit_expected boolean NOT NULL DEFAULT false;
ALTER TABLE audit_events ADD COLUMN review_revision integer,
  ADD COLUMN review_digest char(64),
  ADD CONSTRAINT review_link_pair CHECK (
    (review_revision IS NULL AND review_digest IS NULL) OR
    (review_revision IS NOT NULL AND review_revision > 0 AND review_digest IS NOT NULL
      AND entity='local_claim' AND review_digest ~ '^[a-f0-9]{64}$'));
CREATE UNIQUE INDEX review_event_revision ON audit_events(entity_id,review_revision)
  WHERE review_revision IS NOT NULL;

-- Include the exact saved note in the fingerprint, never in the exported rows.
CREATE FUNCTION review_fingerprint(r local_review_actions, e audit_events) RETURNS text
LANGUAGE SQL STABLE AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(
   r.claim_id,r.revision,r.at AT TIME ZONE 'UTC',r.actor_id,r.acting_role,r.owner,
   r.action,r.note,r.investigation,r.comparison,r.proposal,r.roster_record,r.plan_record,
   r.support_record,e.id,e.actor,e.action,e.employee_id,e.employee_role
 )::text,'UTF8')),'hex')
$$;
CREATE FUNCTION capture_review_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r local_review_actions;
BEGIN
 SELECT * INTO STRICT r FROM local_review_actions
 WHERE claim_id=NEW.entity_id AND revision=NEW.review_revision;
 IF NEW.at<>r.at OR NEW.actor IS DISTINCT FROM 'simulated ' || lower(r.acting_role)
    OR (NEW.employee_id IS NULL)<>(NEW.employee_role IS NULL)
 THEN RAISE EXCEPTION 'Mismatched review link'; END IF;
 NEW.review_digest := review_fingerprint(r,NEW);
 RETURN NEW;
END;
$$;
CREATE TRIGGER capture_review_link BEFORE INSERT ON audit_events
FOR EACH ROW WHEN (NEW.review_revision IS NOT NULL) EXECUTE FUNCTION capture_review_link();
CREATE TRIGGER preserve_review_requirement BEFORE UPDATE OF audit_expected ON local_review_actions
FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_review_link BEFORE UPDATE OF review_revision,review_digest ON audit_events
FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
