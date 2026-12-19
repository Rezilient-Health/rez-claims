ALTER TABLE local_review_actions ADD COLUMN comparison jsonb,
  ADD CONSTRAINT prior_comparison_check CHECK (comparison IS NULL OR (
    investigation IS NULL AND proposal IS NULL AND acting_role IS NOT DISTINCT FROM 'REVIEWER'
    AND owner = 'REVIEWER' AND action IN ('ASSIGN','NOTE')
    AND jsonb_typeof(comparison) = 'object'
    AND (comparison->'current'->>'id')::uuid IS NOT DISTINCT FROM claim_id
    AND (comparison->'prior'->>'id')::uuid IS NOT NULL
    AND (comparison->'prior'->>'id')::uuid <> claim_id
  ));
CREATE UNIQUE INDEX prior_comparison_pair ON local_review_actions
  (claim_id, (comparison->'prior'->>'id')) WHERE comparison IS NOT NULL;
