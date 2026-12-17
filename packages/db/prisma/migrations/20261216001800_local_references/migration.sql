CREATE TABLE local_references (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version text UNIQUE NOT NULL CHECK(version LIKE 'SYN-LAB-%'),
 content jsonb NOT NULL, digest char(64) NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now()
);
ALTER TABLE local_batches ADD COLUMN reference_version text REFERENCES local_references(version),
 ADD CHECK(reference_version IS NULL OR NOT s3_demo);
