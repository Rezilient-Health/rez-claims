BEGIN;
ALTER TABLE local_dispute_events
 DROP CONSTRAINT local_dispute_events_decision_check,
 ADD CONSTRAINT local_dispute_events_decision_check CHECK
 (decision IN ('OPEN','ESCALATE','APPEAL','NO_CHANGE','PROPOSE','AUTHORIZE','DECLINE'));
-- An appeal and an internal escalation are alternative referrals on one dispute.
CREATE UNIQUE INDEX one_dispute_referral ON local_dispute_events (request_id)
 WHERE decision IN ('ESCALATE','APPEAL');
COMMIT;
