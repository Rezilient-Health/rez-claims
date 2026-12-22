BEGIN;
-- Historical referrals have no provable link. Keep their original digest intact.
ALTER TABLE local_review_actions ADD COLUMN review_id uuid UNIQUE;
CREATE TRIGGER preserve_review_signoff BEFORE UPDATE OF review_id ON local_review_actions
FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();

CREATE FUNCTION validate_assisted_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.investigation IS NULL) <> (NEW.review_id IS NULL) THEN
   RAISE EXCEPTION 'Missing assisted review or evidence';
 END IF;
 IF NEW.review_id IS NOT NULL AND (NOT NEW.audit_expected OR
    NOT EXISTS (
      SELECT 1 FROM local_investigation_steps s
      WHERE s.review_id=NEW.review_id AND s.step='REVIEWED' AND s.claim_id=NEW.claim_id
        AND s.revision=NEW.revision-1 AND s.team=NEW.acting_role AND s.evidence=NEW.investigation
        AND NOT EXISTS (SELECT 1 FROM local_investigation_steps d
                        WHERE d.review_id=s.review_id AND d.step='DECLINED')
    )) THEN RAISE EXCEPTION 'Invalid assisted review'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER validate_assisted_review BEFORE INSERT ON local_review_actions
FOR EACH ROW EXECUTE FUNCTION validate_assisted_review();

ALTER FUNCTION review_fingerprint(local_review_actions,audit_events) RENAME TO original_review_fingerprint;
CREATE FUNCTION review_fingerprint(r local_review_actions, e audit_events) RETURNS text
LANGUAGE SQL STABLE AS $$
 SELECT CASE WHEN r.review_id IS NULL THEN original_review_fingerprint(r,e)
 ELSE (
   SELECT encode(sha256(convert_to(jsonb_build_array(original_review_fingerprint(r,e),
          r.review_id,s.event_id,a.at AT TIME ZONE 'UTC',s.summary)::text,'UTF8')),'hex')
   FROM local_investigation_steps s JOIN audit_events a ON a.id=s.event_id
   WHERE s.review_id=r.review_id AND s.step='REVIEWED' AND s.claim_id=r.claim_id
     AND s.revision=r.revision-1 AND s.team=r.acting_role AND s.evidence=r.investigation
     AND a.action='INVESTIGATION_REVIEWED' AND a.entity='local_claim' AND a.entity_id=r.claim_id
     AND a.actor=e.actor AND a.employee_id IS NOT DISTINCT FROM e.employee_id
     AND a.employee_role IS NOT DISTINCT FROM e.employee_role
     AND NOT EXISTS (SELECT 1 FROM local_investigation_steps d
                     WHERE d.review_id=s.review_id AND d.step='DECLINED')
 ) END
$$;
COMMIT;
