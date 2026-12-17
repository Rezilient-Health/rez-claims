CREATE TABLE local_employer_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_code text NOT NULL CHECK(group_code ~ '^SYN-[A-Z0-9][A-Z0-9-]{0,30}$'),
 revision integer NOT NULL CHECK(revision >= 0),
 person_id uuid REFERENCES local_claim_people(id),
 change jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(group_code,revision),
 CHECK(change->>'group' = group_code AND (change->>'revision')::integer = revision),
 CHECK((revision=0) = (change->>'action'='register_employer')),
 CHECK((person_id IS NOT NULL) = (change->>'action'='add_coverage')),
 CHECK(person_id IS NOT DISTINCT FROM (change->>'personId')::uuid)
);
