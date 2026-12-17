BEGIN;
ALTER TABLE local_batches ADD COLUMN s3_demo boolean NOT NULL DEFAULT false,
 ADD COLUMN exchange_tick timestamptz(3);
CREATE TABLE demo_objects (
 object_key text PRIMARY KEY CHECK (object_key LIKE 'rez-claims-demo/%'),
 batch_id uuid NOT NULL REFERENCES local_batches(id) ON DELETE CASCADE,
 version_id text NOT NULL CHECK (version_id NOT IN ('','null')),
 etag text NOT NULL,
 sha256 char(64) NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 size integer NOT NULL CHECK(size BETWEEN 1 AND 65536),
 verified_at timestamptz(3)
);
CREATE INDEX demo_objects_batch ON demo_objects(batch_id);
COMMIT;
