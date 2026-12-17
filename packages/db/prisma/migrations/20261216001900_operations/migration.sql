BEGIN;
ALTER TABLE local_batches ADD COLUMN replay_of uuid REFERENCES local_claims(id);
CREATE TABLE local_settings(id integer PRIMARY KEY CHECK(id=1),version integer NOT NULL,settings jsonb NOT NULL);
CREATE UNIQUE INDEX local_return_ref ON local_events(evidence_ref) WHERE action='PAYMENT_RETURNED';
COMMIT;
