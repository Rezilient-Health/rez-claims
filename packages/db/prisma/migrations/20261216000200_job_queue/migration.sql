BEGIN;
CREATE TABLE claim_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key CHAR(64) NOT NULL UNIQUE CHECK (idempotency_key ~ '^[a-f0-9]{64}$'),
  status TEXT NOT NULL DEFAULT 'READY' CHECK (status IN ('READY','RUNNING','DONE','DEAD')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL CHECK (max_attempts BETWEEN 1 AND 30),
  next_attempt_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  locked_at TIMESTAMPTZ(3),
  locked_by UUID,
  lease UUID,
  last_error TEXT CHECK (last_error IN ('TRANSIENT','LEASE_EXPIRED')),
  CHECK (attempts BETWEEN 0 AND max_attempts),
  CHECK ((status = 'RUNNING' AND locked_at IS NOT NULL AND locked_by IS NOT NULL AND lease IS NOT NULL)
      OR (status <> 'RUNNING' AND locked_at IS NULL AND locked_by IS NULL AND lease IS NULL)),
  CHECK (status <> 'READY' OR attempts < max_attempts),
  CHECK (status <> 'DEAD' OR attempts = max_attempts)
);
CREATE INDEX claim_jobs_status_next_attempt_at_id_idx ON claim_jobs(status,next_attempt_at,id);
CREATE INDEX claim_jobs_status_locked_at_idx ON claim_jobs(status,locked_at);
CREATE TABLE dead_letters (
  job_id UUID PRIMARY KEY REFERENCES claim_jobs(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  alerted_at TIMESTAMPTZ(3)
);
CREATE TABLE control_number_sequences (
  scope TEXT PRIMARY KEY CHECK (scope ~ '^[a-zA-Z0-9_.:-]{1,80}$'),
  last_value BIGINT NOT NULL CHECK (last_value > 0)
);
COMMIT;
