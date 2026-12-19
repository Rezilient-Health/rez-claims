BEGIN;
-- Backfill existing synthetic evidence without rewriting the immutable source.
LOCK TABLE local_mixed_claims IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE local_mixed_people (
  claim_id uuid PRIMARY KEY REFERENCES local_mixed_claims(id),
  person_id uuid NOT NULL REFERENCES local_claim_people(id)
);
CREATE INDEX local_mixed_people_person_id_idx ON local_mixed_people(person_id);
INSERT INTO local_claim_people(namespace, person_token)
SELECT DISTINCT 'synthetic-v1', canonical->>'memberId'
FROM local_mixed_claims ORDER BY 2
ON CONFLICT (namespace,person_token) DO NOTHING;
INSERT INTO local_mixed_people(claim_id, person_id)
SELECT c.id, p.id FROM local_mixed_claims c
JOIN local_claim_people p ON p.namespace='synthetic-v1'
AND p.person_token=c.canonical->>'memberId';
CREATE TRIGGER preserve_mixed_person BEFORE UPDATE OR DELETE ON local_mixed_people
  FOR EACH ROW EXECUTE FUNCTION preserve_mixed_claim();
COMMIT;
