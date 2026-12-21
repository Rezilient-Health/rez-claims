BEGIN;
CREATE TABLE local_employee_signouts (
  session_digest char(64) PRIMARY KEY,
  employee_id uuid NOT NULL,
  employee_role text NOT NULL,
  signed_out_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER preserve_employee_signouts BEFORE UPDATE OR DELETE ON local_employee_signouts
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
