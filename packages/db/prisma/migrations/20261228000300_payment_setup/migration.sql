BEGIN;
CREATE TABLE sandbox_payment_bindings (
 id uuid PRIMARY KEY,
 account uuid NOT NULL REFERENCES local_batches(id),
 credential_scope uuid UNIQUE NOT NULL,
 fingerprint char(64) NOT NULL,
 UNIQUE (account, id)
);
CREATE TABLE sandbox_payment_steps (
 account uuid NOT NULL,
 revision integer NOT NULL CHECK (revision > 0),
 connection uuid NOT NULL,
 command text NOT NULL CHECK (command IN ('connect','test','verify','select','disable','reconnect')),
 result text NOT NULL CHECK (result IN ('connected','tested','failed','verified','selected','disabled')),
 employee uuid NOT NULL,
 role text NOT NULL CHECK (role = CASE WHEN command='verify' THEN 'finance' ELSE 'admin' END),
 audit uuid NOT NULL UNIQUE REFERENCES audit_events(id),
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY (account,revision),
 FOREIGN KEY (account,connection) REFERENCES sandbox_payment_bindings(account,id)
);
CREATE FUNCTION preserve_payment_setup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Payment setup history is immutable';
END;
$$;
CREATE TRIGGER preserve_payment_binding BEFORE UPDATE OR DELETE ON sandbox_payment_bindings
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
CREATE TRIGGER preserve_payment_step BEFORE UPDATE OR DELETE ON sandbox_payment_steps
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
