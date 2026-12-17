CREATE TABLE local_roles (
 batch_id uuid NOT NULL REFERENCES local_batches(id) ON DELETE CASCADE,
 actor_id uuid NOT NULL,
 role text NOT NULL CHECK (role IN ('reviewer','payment_approver','admin')),
 revoked boolean NOT NULL DEFAULT false,
 PRIMARY KEY(batch_id,actor_id,role)
);
INSERT INTO local_roles(batch_id,actor_id,role)
SELECT id,'00000000-0000-4000-8000-000000000001'::uuid,'reviewer' FROM local_batches
UNION ALL SELECT id,'00000000-0000-4000-8000-000000000002'::uuid,'payment_approver' FROM local_batches;
ALTER TABLE local_events ADD COLUMN actor_id uuid,
 ADD COLUMN evidence_ref uuid, ADD COLUMN resolution text CHECK(resolution='DISTINCT_SYNTHETIC_ENCOUNTER');
