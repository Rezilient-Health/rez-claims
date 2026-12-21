ALTER TABLE local_plan_events ADD COLUMN correction text,
  ADD CONSTRAINT correction_requires_rejection CHECK (
    correction IS NULL OR (action = 'reject' AND correction IN ('SOURCE','DATES','PROVISION'))
  );
