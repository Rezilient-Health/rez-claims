BEGIN;
CREATE TABLE local_batches (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 trigger_at TEXT NOT NULL CHECK(trigger_at IN ('INITIATION','SETTLEMENT')),
 ready BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE local_claims (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 batch_id UUID NOT NULL REFERENCES local_batches(id),
 scenario TEXT NOT NULL,
 receipt_id UUID UNIQUE NOT NULL REFERENCES inbound_files(receipt_id),
 job_id UUID UNIQUE REFERENCES claim_jobs(id),
 canonical JSONB,
 review JSONB,
 claim_state TEXT NOT NULL CHECK(claim_state IN ('REJECTED','QUEUED','HELD','REVIEW','APPROVED')),
 payment_state TEXT NOT NULL DEFAULT 'NONE' CHECK(payment_state IN ('NONE','RESERVED','INITIATED','SETTLED','RECONCILED')),
 remit_state TEXT NOT NULL DEFAULT 'NONE' CHECK(remit_state IN ('NONE','READY','SENT','ACKNOWLEDGED')),
 reasons TEXT[] NOT NULL,
 version INTEGER NOT NULL DEFAULT 0,
 UNIQUE(batch_id,scenario),
 CHECK ((claim_state='REJECTED')=(job_id IS NULL)),
 CHECK (claim_state='APPROVED' OR (payment_state='NONE' AND remit_state='NONE')),
 CHECK (remit_state='NONE' OR payment_state IN ('INITIATED','SETTLED','RECONCILED')),
 CHECK (payment_state<>'RECONCILED' OR remit_state='ACKNOWLEDGED')
);
CREATE TABLE local_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 claim_id UUID NOT NULL REFERENCES local_claims(id),
 action TEXT NOT NULL,
 actor TEXT NOT NULL,
 at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 revision INTEGER NOT NULL,
 amount INTEGER CHECK(amount>=0),
 UNIQUE(claim_id,revision),
 UNIQUE(claim_id,action)
);
CREATE TABLE local_documents (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 claim_id UUID NOT NULL REFERENCES local_claims(id),
 kind TEXT NOT NULL CHECK(kind IN ('TA1','999','277CA','835')),
 payload JSONB NOT NULL,
 sent_at TIMESTAMPTZ(3),
 sha256 CHAR(64),
 CHECK ((sent_at IS NULL)=(sha256 IS NULL)),
 UNIQUE(claim_id,kind)
);
COMMIT;
