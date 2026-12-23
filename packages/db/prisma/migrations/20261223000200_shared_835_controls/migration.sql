BEGIN;
ALTER TABLE local_correction_controls
 ALTER COLUMN event_id DROP NOT NULL,
 ADD COLUMN reversal_id uuid REFERENCES local_schedule_steps(event_id),
 ADD CONSTRAINT single_control_owner CHECK (num_nonnulls(event_id, reversal_id) = 1);
CREATE INDEX local_correction_controls_reversal_id_idx ON local_correction_controls(reversal_id);

-- Preserve earlier offsets. An unstaged legacy reversal has no saved ISA13 yet.
-- Use the same compact JSON array as the scoped controls on replacement claims.
-- Fail the transaction on conflicting historical ownership rather than picking a winner.
WITH offsets AS (
 SELECT s.event_id, s.original_key, t.evidence AS data
 FROM local_schedule_steps s JOIN local_schedule_tasks t ON t.id=s.task_id
 WHERE s.step='REVERSE'
), controls AS (
 SELECT o.event_id, o.data, item.kind, item.value
 FROM offsets o
 LEFT JOIN local_schedule_steps staged ON staged.original_key=o.original_key AND staged.step='STAGE_835'
 CROSS JOIN LATERAL (VALUES
   ('trace', o.data#>>'{settlement,trace}'),
   ('trace', o.data#>>'{settlement,correctionTrace}'),
   ('control', split_part(staged.document, substr(staged.document,4,1),14))
 ) item(kind,value)
 WHERE item.kind='trace' OR staged.event_id IS NOT NULL
)
INSERT INTO local_correction_controls(reversal_id,scope_key)
SELECT event_id, encode(sha256(convert_to('[' || to_json(data->>'organization')::text || ',' ||
 to_json(data->>'group')::text || ',' || to_json(kind)::text || ',' || to_json(value)::text || ']', 'UTF8')), 'hex')
FROM controls;
COMMIT;
