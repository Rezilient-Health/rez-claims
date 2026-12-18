-- Historical notes alone cannot establish which evidence was checked.
ALTER TABLE local_review_actions ADD COLUMN investigation jsonb,
  ADD CONSTRAINT confirmed_investigation CHECK (investigation IS NULL OR (
    proposal IS NULL AND acting_role IS NOT NULL AND owner IN ('BENEFITS','PRICING')
    AND ((action = 'ESCALATE' AND acting_role = 'REVIEWER')
      OR (action = 'NOTE' AND acting_role = owner))
    AND jsonb_typeof(investigation) = 'object'
    AND investigation ?& ARRAY['source','roster','schedule']
    AND investigation - ARRAY['source','roster','schedule'] = '{}'::jsonb
    AND (investigation->>'source') ~ '^[0-9a-f]{64}$'
    AND (investigation->>'roster')::uuid IS NOT NULL
    AND (investigation->>'schedule')::uuid IS NOT NULL
    AND jsonb_typeof(investigation->'source') = 'string'
  ));
