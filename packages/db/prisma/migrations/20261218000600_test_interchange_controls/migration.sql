CREATE TABLE test_interchange_controls (
  receipt_id uuid PRIMARY KEY REFERENCES inbound_files(receipt_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  scope_hash char(64) NOT NULL CHECK (scope_hash ~ '^[0-9a-f]{64}$'),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  conflict_with uuid,
  UNIQUE (receipt_id, scope_hash),
  FOREIGN KEY (conflict_with, scope_hash) REFERENCES test_interchange_controls(receipt_id, scope_hash)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (conflict_with IS NULL OR conflict_with <> receipt_id)
);
CREATE UNIQUE INDEX test_control_owner ON test_interchange_controls(scope_hash) WHERE conflict_with IS NULL;
