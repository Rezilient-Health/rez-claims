import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { testEligibilityReader } from '@rez-claims/db';

test('eligibility projection is scoped and preserves dated ambiguous records', async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.pathname, '/claims_integration_test');
  assert.ok(['localhost', '127.0.0.1', 'postgres'].includes(url.hostname));
  const pool = new Pool({ connectionString: url.href, max: 1 });
  t.after(async () => pool.end());
  // An unexpected existing table must abort the test before insertion or cleanup.
  await pool.query(`CREATE TABLE public.eligibility(
  id uuid PRIMARY KEY, organization_id uuid, group_id text, health_plan_id uuid,
  eligibility_source_id uuid, tpa_id uuid, insurance_member_id text,dependency_code text,
  status text, is_possible_duplicate_of uuid, start_date timestamp, end_date timestamp)`);
  try {
    const organizationId = randomUUID(),
      healthPlanId = randomUUID(),
      sourceId = randomUUID(),
      tpaId = randomUUID();
    const id = randomUUID(),
      patientId = randomUUID();
    const scope = {
      enabled: true as const,
      receipt: randomUUID(),
      ordinal: 1,
      revision: 1,
      organization: 'SYN-ORG',
      group: 'SYN-GROUP',
      plan: 'SYN-PLAN',
      payer: 'SYN-PAYER',
      system: 'SYN-SYSTEM',
      location: 'SYN-SITE',
      funding: 'SYN-ACCOUNT',
      contract: 'SYN-CONTRACT',
      schedule: 'SYN-SCHEDULE',
      network: 'SYN-NET',
      roster: 'SYN-ROSTER',
      issuer: 'SYN-ISSUER',
      claimId: randomUUID(),
      patientId,
      subscriberId: patientId,
      reference: 'SYN-REFERENCE',
      archive: 'a'.repeat(64),
      policyVersion: 'SYN-V',
      eligibilityVersion: 'SYN-E',
      engagementVersion: 'SYN-G',
      individual: 'SYN-PERSON',
      eligibilityId: 'SYN-ID',
      member: 'SYN-SUB',
      relationship: 'self' as const,
    };
    const read = testEligibilityReader(pool, {
      ...scope,
      organizationId,
      healthPlanId,
      sourceId,
      tpaId,
      verifiedThrough: '2026-12-09',
      engagement: [],
      identities: [
        {
          id,
          eligibilityId: scope.eligibilityId,
          patientId,
          subscriberId: patientId,
          individual: scope.individual,
        },
      ],
      self: 'SELF',
      dependent: 'CHILD',
      covered: 'ACTIVE',
      dayBoundary: 'inclusive-midnight',
    });
    const insert = 'INSERT INTO public.eligibility VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL,$10,$11)';
    const args = [
      id,
      organizationId,
      scope.group,
      healthPlanId,
      sourceId,
      tpaId,
      scope.member,
      'SELF',
      'ACTIVE',
      '2026-01-01',
      '2026-12-08',
    ];
    await pool.query(insert, args);
    for (const i of [1, 2, 3, 4, 5, 6]) {
      const other = [...args];
      other[0] = randomUUID();
      other[i] = randomUUID();
      await pool.query(insert, other);
    }
    const { rows } = await read(scope);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.end, '2026-12-08');
    assert.equal(rows[0]?.duplicate, false);
    await pool.query('UPDATE public.eligibility SET is_possible_duplicate_of=$1 WHERE id=$2', [
      randomUUID(),
      id,
    ]);
    assert.equal((await read(scope)).rows[0]?.duplicate, true);
    await pool.query("UPDATE public.eligibility SET start_date='2026-01-01 08:01' WHERE id=$1", [id]);
    await assert.rejects(read(scope));
    assert.equal((await pool.query('SHOW transaction_read_only')).rows[0].transaction_read_only, 'off');
  } finally {
    await pool.query('DROP TABLE public.eligibility');
  }
});
