CREATE TABLE local_intake (
 id integer PRIMARY KEY CHECK(id=1),
 revision integer NOT NULL DEFAULT 0,
 minutes integer NOT NULL DEFAULT 15 CHECK(minutes BETWEEN 1 AND 1440),
 remaining integer NOT NULL DEFAULT 0 CHECK(remaining BETWEEN 0 AND 10),
 next_at timestamptz(3),
 heartbeat timestamptz(3),
 last_batch uuid,
 CHECK ((remaining=0)=(next_at IS NULL))
);
INSERT INTO local_intake(id) VALUES(1);
