CREATE TABLE inbound_files (
    receipt_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_hash CHAR(64) NOT NULL CHECK (source_hash ~ '^[a-f0-9]{64}$'),
    sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
    size BIGINT NOT NULL CHECK (size BETWEEN 0 AND 9007199254740991),
    archive_ref TEXT NOT NULL CHECK (archive_ref = sha256 || '.bin'),
    received_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    duplicate_of UUID REFERENCES inbound_files(receipt_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CHECK (duplicate_of IS DISTINCT FROM receipt_id),
    UNIQUE (source_hash, sha256)
);

-- A distinct delivery may reference a prior receipt, but only one original exists per digest.
CREATE UNIQUE INDEX inbound_files_original_sha256 ON inbound_files (sha256)
    WHERE duplicate_of IS NULL;
CREATE INDEX inbound_files_received_at_receipt_id_idx ON inbound_files(received_at, receipt_id);

CREATE TABLE audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id UUID NOT NULL,
    at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX audit_events_entity_entity_id_at_idx ON audit_events(entity, entity_id, at);
