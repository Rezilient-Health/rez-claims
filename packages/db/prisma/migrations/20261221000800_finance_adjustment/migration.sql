BEGIN;
ALTER TABLE local_dispute_events
 DROP CONSTRAINT local_dispute_events_decision_check,
 ADD COLUMN adjustment jsonb,
 ADD COLUMN authorization_key char(64) UNIQUE,
 ADD CONSTRAINT local_dispute_events_decision_check CHECK
 (decision IN ('OPEN','ESCALATE','NO_CHANGE','PROPOSE','AUTHORIZE','DECLINE')),
 ADD CONSTRAINT adjustment_evidence CHECK
 ((decision IN ('PROPOSE','AUTHORIZE','DECLINE'))=(adjustment IS NOT NULL)),
 ADD CONSTRAINT adjustment_once CHECK ((decision='AUTHORIZE')=(authorization_key IS NOT NULL));
COMMIT;
