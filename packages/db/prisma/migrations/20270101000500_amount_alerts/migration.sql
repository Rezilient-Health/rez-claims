BEGIN;
ALTER TABLE audit_events ADD COLUMN amount_alert jsonb,
  ADD CONSTRAINT amount_alert_fields CHECK (
    (entity <> 'amount_alert' AND amount_alert IS NULL) OR
    (entity = 'amount_alert' AND amount_alert IS NOT NULL AND
      amount_alert ?& ARRAY['group','revision','recipient','basis','threshold','enabled'] AND
      amount_alert->>'recipient' IN ('admin','finance') AND
      ((action='SET_AMOUNT_RULE' AND actor IN ('sandbox','finance')) OR
       (action='QUEUE_AMOUNT_NOTICE' AND amount_alert ?& ARRAY['claim','batch','amount']
        AND entity_id=(amount_alert->>'claim')::uuid))));
CREATE UNIQUE INDEX amount_rule_revision ON audit_events
  ((amount_alert->>'group'),(amount_alert->>'revision')) WHERE entity='amount_alert' AND action='SET_AMOUNT_RULE';
CREATE UNIQUE INDEX amount_notice_once ON audit_events
  (entity_id,(amount_alert->>'group'),(amount_alert->>'revision')) WHERE entity='amount_alert' AND action='QUEUE_AMOUNT_NOTICE';
CREATE TRIGGER preserve_amount_alert BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity='amount_alert') EXECUTE FUNCTION preserve_history_export();
CREATE TRIGGER prevent_amount_reclassification BEFORE UPDATE OF entity ON audit_events
  FOR EACH ROW WHEN (NEW.entity='amount_alert') EXECUTE FUNCTION preserve_history_export();
COMMIT;
