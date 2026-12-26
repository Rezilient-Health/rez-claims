-- Independent of local_original_links so a missing lookup cannot hide an
-- earlier task. Index only the identifiers retained by immutable evidence.
CREATE INDEX local_task_original_evidence ON local_schedule_tasks (
  (evidence->>'organization'), (evidence->>'group'),
  (COALESCE(evidence->>'linkedOriginal', evidence#>>'{replacement,original}',
    evidence#>>'{unpaidVoid,original}', evidence#>>'{settlement,original}',
    evidence#>>'{exposure,adjustment,original}'))
);
CREATE INDEX local_task_control_evidence ON local_schedule_tasks (
  (evidence->>'organization'), (evidence->>'group'), (evidence->>'form'),
  (COALESCE(evidence->>'linkedControl', evidence#>>'{replacement,payerControl}', evidence#>>'{unpaidVoid,payerControl}'))
);
