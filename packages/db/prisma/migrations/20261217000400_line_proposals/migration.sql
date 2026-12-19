-- A reviewer may ask Pricing to evaluate a hypothetical amount.
-- The priced claim and financial events remain unchanged.
ALTER TABLE local_review_actions ADD COLUMN proposal jsonb,
  ADD CONSTRAINT local_proposal_escalation CHECK (
    proposal IS NULL OR
    (action = 'ESCALATE' AND owner = 'PRICING' AND jsonb_typeof(proposal) = 'object')
  );
