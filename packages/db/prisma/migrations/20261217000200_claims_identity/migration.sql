-- The generated fixture namespace guarantees a person-specific token.
-- It is never a matching rule for partner data or subscriber identifiers.
CREATE TABLE local_claim_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  namespace text NOT NULL CHECK (namespace = 'synthetic-v1'),
  person_token text NOT NULL CHECK (person_token ~ '^SYN-M[0-9]+$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (namespace, person_token)
);
ALTER TABLE local_claims ADD COLUMN person_id uuid REFERENCES local_claim_people(id);
CREATE INDEX local_claims_person_id_idx ON local_claims(person_id);

INSERT INTO local_claim_people(namespace, person_token)
SELECT DISTINCT 'synthetic-v1', canonical->>'memberId'
FROM local_claims WHERE canonical->>'payerId' = 'SYN-P'
AND canonical->>'memberId' ~ '^SYN-M[0-9]+$';

UPDATE local_claims c SET person_id = p.id FROM local_claim_people p
WHERE c.canonical->>'payerId' = 'SYN-P' AND c.canonical->>'memberId' = p.person_token;
