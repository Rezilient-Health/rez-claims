import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { createReceiptStore, familyExample, mixedFixture } from '@rez-claims/db';
import { InboundReceiptPoller, localLine } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { previewMixedReceipt } from '@rez-claims/worker';
import { browserSandbox } from './lab-db.mjs';

const period = { start: '2026-01-01', end: '2026-12-31' };
const rate = (code, rate_cents, entry_id) => ({
  code_start: code,
  code_end: code,
  entry_id,
  rate_cents,
  setting: 'PROFESSIONAL',
  modifiers: [],
  code_system: 'SYN',
  basis: 'PER_UNIT',
  percent_bps: null,
});
const rates = new Map([
  ['SYN-V0', [rate('VISIT', 12500, 'SYN-A')]],
  [
    'SYN-V1',
    [rate('VISIT', 11000, 'SYN-B'), rate('LAB', 3000, 'SYN-C'), rate('LAB', 3200, 'SYN-D')],
  ],
  ['SYN-V2', []],
]);

await browserSandbox(async ({ url, root, db }) => {
  const receipts = createReceiptStore(url);
  try {
    const file = JSON.parse(mixedFixture());
    const family = familyExample().companions;
    for (const i of [0, 2]) {
      const source = family[i === 0 ? 0 : 5].companion;
      Object.assign(file.companions[i].companion, {
        memberId: source.memberId,
        syntheticParties: source.syntheticParties,
      });
    }
    const folder = join(root, 'proof');
    const archive = await LocalFolderExchangeAdapter.create(folder);
    await writeFile(join(folder, 'inbound', 'proof.json'), JSON.stringify(file), { flag: 'wx' });
    const poller = new InboundReceiptPoller(archive, receipts);
    await poller.poll(Date.now());
    assert.equal((await poller.poll(Date.now())).failed, 0);
    const [{ id: receiptId }] = await receipts.list();
    const enrollments = file.companions.map(({ companion }, i) => ({
      ...period,
      group: companion.syntheticParties?.groupNumber ?? 'SYN-GROUP-42',
      issuer: 'SYN-I',
      eligibilityId: 'SYN-FAMILY',
      patientToken: companion.memberId,
      individual: 'SYN-I' + i,
      person: 'SYN-P' + i,
      plan: 'SYN-PLAN',
      enrollment: 'SYN-E' + i,
    }));
    const routes = enrollments.map(({ group, plan }, i) => ({
      ...period,
      group,
      plan,
      system: 'SYN-X',
      location: 'SYN-L' + i,
      contract: 'SYN-C' + i,
      schedule: 'SYN-V' + i,
      funding: 'SYN-F' + group,
    }));
    const inputs = file.companions.map(({ claimReference, claimSegment, companion }, i) => {
      const { group, issuer, eligibilityId, individual, person } = enrollments[i];
      const { system, location } = routes[i];
      return {
        receiptId,
        claimReference,
        claimSegment,
        memberId: companion.memberId,
        encounter: {
          group,
          issuer,
          eligibilityId,
          individual,
          system,
          location,
          verifiedPerson: person,
        },
      };
    });
    const preview = () =>
      previewMixedReceipt(receipts, archive, receiptId, { enrollments, routes }, inputs);
    const { claims } = await preview();
    assert.deepEqual(
      claims.map((row) => [
        row.group,
        row.lines[0].person,
        row.claim.syntheticParties?.relationship,
      ]),
      [
        ['SYN-GROUP-41', 'SYN-P0', 'Child'],
        ['SYN-GROUP-42', 'SYN-P1', undefined],
        ['SYN-GROUP-41', 'SYN-P2', 'Self'],
      ],
    );
    const comparisons = claims.map((row) =>
      row.claim.lines.map((line, i) => {
        const id = row.lines[i].schedule;
        const r = localLine(row.claim, line, {
          id,
          effective_from: new Date(period.start),
          effective_through: new Date(period.end),
          entries: rates.get(id),
        });
        return [r.billed, r.paid, r.adjustment, r.hold];
      }),
    );
    assert.deepEqual(comparisons, [
      [[30000, 12500, 17500, null]],
      [
        [30000, 11000, 19000, null],
        [5000, null, null, 'AMBIGUOUS_CODE_MATCH'],
      ],
      [[60000, null, null, 'CODE_NOT_ON_SCHEDULE']],
    ]);
    const original = inputs[0].encounter;
    for (const [encounter, reason, owner] of [
      [null, 'IDENTITY_INCOMPLETE', 'Benefits'],
      [{ ...original, eligibilityId: '' }, 'IDENTITY_INCOMPLETE', 'Benefits'],
      [{ ...original, location: '' }, 'ROUTE_MISSING', 'Pricing'],
      [{ ...original, system: undefined }, 'ROUTE_MISSING', 'Pricing'],
      [{ ...original, location: '', group: '' }, 'IDENTITY_INCOMPLETE', 'Benefits'],
    ]) {
      inputs[0].encounter = encounter;
      const { claims: [affected, ...siblings] } = await preview();
      assert.deepEqual([affected.status, affected.reason, affected.owner], ['held', reason, owner]);
      assert.equal('lines' in affected, false);
      assert.deepEqual(siblings, claims.slice(1));
    }
    // An assignment copied from the subscriber has the same group and
    // coverage. It must not substitute the subscriber's identity or rate.
    inputs[0].encounter = inputs[2].encounter;
    const swapped = await preview();
    assert.equal(swapped.claims[0].reason, 'IDENTITY_CONFLICT');
    assert.equal(swapped.claims[0].owner, 'Benefits');
    assert.equal('lines' in swapped.claims[0], false);
    assert.deepEqual(swapped.claims.slice(1), claims.slice(1));
    inputs[0].encounter = original;
    const token = enrollments[0].patientToken;
    delete enrollments[0].patientToken;
    const missing = await preview();
    assert.equal(missing.claims[0].reason, 'IDENTITY_INCOMPLETE');
    assert.deepEqual(missing.claims.slice(1), claims.slice(1));
    enrollments[0].patientToken = enrollments[2].patientToken;
    const collision = await preview();
    assert.deepEqual(collision.claims.map(c => c.reason ?? c.status),
      ['IDENTITY_CONFLICT', 'matched', 'IDENTITY_CONFLICT']);
    enrollments[0].patientToken = token;
    assert.deepEqual((await preview()).claims, claims);
    inputs[0].encounter = inputs[1].encounter;
    const changed = await preview();
    assert.equal(changed.claims[0].reason, 'IDENTITY_CONFLICT');
    assert.deepEqual(changed.claims.slice(1), claims.slice(1));
    for (const table of ['local_claims', 'local_events', 'claim_jobs'])
      assert.equal((await db.query('SELECT count(*)::int n FROM ' + table)).rows[0].n, 0);
    console.log(
      'Dependent and subscriber routed independently. No posting for mixed schedule comparisons.',
    );
  } finally {
    await receipts.close();
  }
});
