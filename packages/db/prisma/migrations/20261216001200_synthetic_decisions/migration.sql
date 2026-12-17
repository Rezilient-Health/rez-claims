CREATE TABLE ai_decision_log (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 purpose text NOT NULL CHECK (purpose IN ('map','check','notes')),
 prompt_version text NOT NULL CHECK(prompt_version='synthetic-v1'),
 input_hash char(64) NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
 tokens integer NOT NULL CHECK(tokens>=0),
 latency_ms integer NOT NULL CHECK(latency_ms>=0),
 outcome text NOT NULL CHECK(outcome IN ('UNAVAILABLE','AI_LOW_CONFIDENCE','AI_DISAGREES','ADVISORY_ONLY')),
 output_hash char(64) CHECK(output_hash ~ '^[0-9a-f]{64}$')
);
