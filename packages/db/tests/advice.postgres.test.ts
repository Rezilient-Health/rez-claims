import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from 'pg';
import { createDecisionStore } from '@rez-claims/db';
import { syntheticAdvisor } from '@rez-claims/domain';
import { randomUUID } from 'node:crypto';
test('offline stub persists digests and usage without free text', async (t) => {
  const url = process.env.DATABASE_URL!;
  assert.equal(new URL(url).pathname, '/claims_integration_test');
  const store = createDecisionStore(url);
  const sql = new Client({ connectionString: url });
  await sql.connect();
  let hash = '';
  t.after(async () => {
    await sql.query('DELETE FROM ai_decision_log WHERE input_hash=$1', [hash]);
    await sql.end();
    await store.close();
  });
  const stub = syntheticAdvisor(
    { timeoutMs: 100, attempts: 1, maxTokens: 10, tokenBudget: 10 },
    async () => ({ value: { purpose: 'notes', summary: 'synthetic output' }, tokens: 3 }),
    async (row) => {
      hash = row.inputHash;
      await store.record(row);
    },
  );
  const step = 'SYN-' + randomUUID().toUpperCase();
  const result = await stub('synthetic_only', { purpose: 'notes', holds: ['TEST'], steps: [step] });
  assert.ok(result.advice);
  const { rows } = await sql.query('SELECT * FROM ai_decision_log WHERE input_hash=$1', [hash]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].prompt_version, 'synthetic-v2');
  assert.equal(rows[0].tokens, 3);
  assert.equal(rows[0].outcome, 'ADVISORY_ONLY');
  assert.match(rows[0].output_hash, /^[0-9a-f]{64}$/);
  const copy = `
    INSERT INTO ai_decision_log (purpose, prompt_version, input_hash, tokens, latency_ms, outcome)
    SELECT purpose, $1, input_hash, tokens, latency_ms, outcome FROM ai_decision_log WHERE id=$2
    RETURNING prompt_version`;
  assert.deepEqual((await sql.query(copy, ['synthetic-v1', rows[0].id])).rows, [
    { prompt_version: 'synthetic-v1' },
  ]);
  await assert.rejects(sql.query(copy, ['unknown', rows[0].id]), {
    code: '23514',
    constraint: 'ai_decision_log_prompt_version_check',
  });
  assert.ok(!JSON.stringify(rows).includes(step));
  assert.ok(!JSON.stringify(rows).includes('synthetic output'));
});
