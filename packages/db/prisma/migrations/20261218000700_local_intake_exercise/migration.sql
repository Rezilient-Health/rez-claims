CREATE TABLE local_intake_exercise (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton boolean NOT NULL UNIQUE DEFAULT true CHECK (singleton),
  state text NOT NULL CHECK (state IN ('queued','staged','blocked')),
  attempt integer NOT NULL DEFAULT 1 CHECK (attempt > 0)
);
