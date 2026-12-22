BEGIN;
-- Keep the first task supporting each observed pairing. Retain contradictory
-- historical pairs so that neither can silently win on replay.
CREATE TABLE local_original_links (
  task_id uuid PRIMARY KEY REFERENCES local_schedule_tasks(id) ON DELETE RESTRICT,
  organization text NOT NULL,
  employer_group text NOT NULL,
  form text NOT NULL CHECK (form IN ('837P','837I')),
  payer_control text NOT NULL,
  original text NOT NULL
);
CREATE INDEX local_original_links_control ON local_original_links(organization, employer_group, form, payer_control);
CREATE INDEX local_original_links_original ON local_original_links(organization, employer_group, original);

-- Older replacements and unpaid voids explicitly saved both identifiers. Do not
-- infer missing controls from amounts, names or similar service dates.
INSERT INTO local_original_links
SELECT DISTINCT ON (org, grp, form, control, original) id, org, grp, form, control, original
FROM (
  SELECT id, revision, evidence->>'organization' org, evidence->>'group' grp,
    evidence->>'form' form, pair->>'payerControl' control,
    pair->>'original' original
  FROM local_schedule_tasks
  CROSS JOIN LATERAL (VALUES (evidence->'replacement'), (evidence->'unpaidVoid')) AS links(pair)
) history
WHERE org IS NOT NULL AND grp IS NOT NULL AND form IN ('837P','837I')
  AND control IS NOT NULL AND original IS NOT NULL
ORDER BY org, grp, form, control, original, revision, id;
CREATE TRIGGER preserve_original_links BEFORE UPDATE OR DELETE ON local_original_links
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
