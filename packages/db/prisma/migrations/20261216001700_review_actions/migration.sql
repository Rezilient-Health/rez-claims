ALTER TABLE local_claims ADD COLUMN owner text CHECK(owner IN ('REVIEWER','BENEFITS','PRICING')),
 ADD COLUMN escalated boolean NOT NULL DEFAULT false,
 ADD CHECK(NOT escalated OR (owner IS NOT NULL AND claim_state IN ('REVIEW','HELD')));
CREATE TABLE local_review_actions(
 claim_id uuid NOT NULL REFERENCES local_claims(id) ON DELETE CASCADE,
 revision int NOT NULL, actor_id uuid NOT NULL, at timestamptz(3) NOT NULL DEFAULT now(),
 action text NOT NULL CHECK(action IN ('ASSIGN','NOTE','ESCALATE','RETURN')),
 owner text NOT NULL CHECK(owner IN ('REVIEWER','BENEFITS','PRICING')),
 note text NOT NULL CHECK(length(note) BETWEEN 3 AND 240),
 PRIMARY KEY(claim_id,revision)
);
