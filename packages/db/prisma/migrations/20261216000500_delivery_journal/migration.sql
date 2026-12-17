CREATE TABLE outbound_files (
 id UUID PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind='SYNTHETIC'),
 object_key TEXT UNIQUE NOT NULL CHECK(object_key=id::text||'.txt'),
 sha256 CHAR(64) NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 size INTEGER NOT NULL CHECK(size>0),
 interchange TEXT UNIQUE NOT NULL,
 group_control TEXT NOT NULL,
 transaction_control TEXT NOT NULL,
 created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 delivered_at TIMESTAMPTZ(3),
 ack_state TEXT NOT NULL DEFAULT 'PENDING' CHECK(ack_state IN ('PENDING','ACCEPTED','REJECTED')),
 ack_kind TEXT CHECK(ack_kind IN ('999','TA1')),
 ack_at TIMESTAMPTZ(3),
 CHECK((ack_state='PENDING' AND ack_kind IS NULL AND ack_at IS NULL)
 OR (ack_state<>'PENDING' AND ack_kind IS NOT NULL AND ack_at IS NOT NULL AND delivered_at IS NOT NULL))
);
CREATE INDEX outbound_files_ack_state_delivered_at_idx ON outbound_files(ack_state,delivered_at);
