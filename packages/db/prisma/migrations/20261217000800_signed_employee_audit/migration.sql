-- Existing role-only and service events have no verified individual attribution.
ALTER TABLE audit_events
  ADD COLUMN employee_id uuid,
  ADD COLUMN employee_role text,
  ADD CONSTRAINT audit_employee_pair CHECK (
    (employee_id IS NULL AND employee_role IS NULL) OR
    (employee_id IS NOT NULL AND employee_role IS NOT NULL AND
     employee_role IN ('reviewer','pricing','benefits','finance','admin','observer'))
  );
CREATE INDEX audit_events_employee_id_at_idx ON audit_events(employee_id, at);
