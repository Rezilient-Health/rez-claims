CREATE TABLE roster_snapshots (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 source_hash CHAR(64) NOT NULL UNIQUE CHECK(source_hash ~ '^[a-f0-9]{64}$'),
 loaded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 records JSONB NOT NULL CHECK(jsonb_typeof(records)='object')
);
