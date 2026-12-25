-- A null value preserves historical records without inferring consent.
ALTER TABLE local_plan_events ADD COLUMN confirmed_base INTEGER,
  ADD CONSTRAINT plan_link_confirmation CHECK (confirmed_base IS NULL OR
    (claim IS NOT NULL AND revision IS NOT NULL AND confirmed_base >= 0 AND
      ((action = 'propose' AND confirmed_base = version - 1) OR
       (action = 'link' AND confirmed_base = version))));
