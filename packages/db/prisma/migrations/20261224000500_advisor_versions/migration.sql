-- Keep historical decisions under the contract used when they were recorded.
ALTER TABLE ai_decision_log
  DROP CONSTRAINT ai_decision_log_prompt_version_check,
  ADD CONSTRAINT ai_decision_log_prompt_version_check
    CHECK (prompt_version IN ('synthetic-v1', 'synthetic-v2'));
