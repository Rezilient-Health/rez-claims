import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decisionLibrary, submissionTasks, submissionChecks } from '@rez-claims/contracts';
import { inspectTestSubmissions } from '@rez-claims/x12';
import { guide } from './analysis/guided.mjs';
import { testFiles } from './submission-fixtures.mjs';
const library = decisionLibrary(
  readFileSync(new URL('../docs/GUIDED_ASSISTANCE.md', import.meta.url), 'utf8'),
);
const parse = (text) => inspectTestSubmissions(Buffer.from(text));
const source = (name) => testFiles.find((x) => x.name === name).text;
const tasks = (item) => submissionTasks(item, library);
const seen = new Set();
for (const { name, form, text, expected } of testFiles) {
  test('837 test submission ' + name, () => {
    const items = parse(text);
    assert.equal(items.length, expected.length);
    for (const [index, item] of items.entries()) {
      assert.equal(item.form, form);
      const result = tasks(item);
      const checks = [result.primary, ...result.remaining];
      assert.deepEqual(
        checks.map((t) => t.key),
        expected[index],
      );
      assert.equal(result.paymentAllowed, false);
      for (const t of checks) {
        const state = {
          authorized: true,
          current: true,
          pending: false,
          inspected: false,
          facts: t.evidence.map(() => 'confirmed'),
        };
        const manual = guide(t.key, { ...state, enabled: false });
        assert.deepEqual(guide(t.key, { ...state, enabled: true }), manual);
        assert.equal(manual.kind, 'HUMAN_REVIEW');
        assert.equal(manual.owner, t.owner);
        assert.equal(manual.action, t.next);
        assert.equal(
          guide(t.key, { ...state, authorized: false, enabled: true }).kind,
          'WAIT_FOR_OWNER',
        );
        assert.equal(guide(t.key, { ...state, current: false, enabled: true }).kind, 'REFRESH');
        assert.ok(!JSON.stringify(result).includes(item.reference));
      }
    }
  });
}
test('every submission instruction has a fixture and the service lines retain cents and references', () => {
  for (const { text } of testFiles)
    for (const item of parse(text)) {
      const result = tasks(item);
      for (const t of [result.primary, ...result.remaining]) seen.add(t.key);
    }
  assert.deepEqual([...seen].sort(), submissionChecks.map((c) => 'submission/' + c).sort());
  const [multi] = parse(source('multiple'));
  assert.equal(multi.cents, 15025);
  assert.deepEqual(
    multi.lines.map((l) => l.cents),
    [10025, 5000],
  );
  assert.deepEqual(tasks(multi).remaining[0].lines, ['1']);
  assert.equal(parse(source('I-void'))[0].prior[0], 'SYN-ORIGINAL');
});
test('reject unsafe envelopes, invalid parent relationships and incorrect test guides', () => {
  const s = source('office');
  for (const bad of [
    s.slice(0, -2),
    s.replace('*T*:', '*P*:'),
    s.replace('HL*2*1', 'HL*2*9'),
    s.replace('ST*837', 'ST*835'),
    s.replace('SE*', 'SE*999'),
    s.replaceAll('005010X222A1', 'UNKNOWN'),
  ])
    assert.throws(() => parse(bad));
});
test('malformed lines and conflicting prior evidence cannot continue as ordinary submissions', () => {
  const s = source('office');
  for (const bad of [
    s.replace('SV1', 'SV2'),
    s.replace('D8*20261208', 'D8*20260230'),
    s.replace('100.25', '100.259'),
    s.replace('LX*1', 'LX*2'),
    s.replace('UN*1', 'UN*0'),
  ])
    assert.equal(tasks(parse(bad)[0]).primary.key, 'submission/repair');
  const repeated = source('P-replace').replace('HI*ABK:Z0000', 'REF*F8*SYN-OTHER');
  assert.equal(tasks(parse(repeated)[0]).primary.key, 'submission/prior');
});
test('a change to the encoded frequency changes routing without changing file name or charge', () => {
  const s = source('office');
  const changed = s.replace('11:B:1', '11:B:8');
  assert.equal(tasks(parse(changed)[0]).primary.key, 'submission/prior');
  const alternate = changed.replaceAll(':', '>').replaceAll('*', '|').replaceAll('~', '!');
  assert.deepEqual(parse(alternate), parse(changed));
});

import { createHash } from 'node:crypto';
import { planTest837 } from '../apps/worker/dist/claimArchive.js';
import { route } from './submission-fixtures.mjs';
test('archive planner verifies bytes and route, suppresses duplicate work and excludes patient fields', async () => {
  for (const { form, text, expected } of testFiles) {
    const bytes = Buffer.from(text);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const receipts = {
      archiveMetadata: async (id) => ({
        receipt_id: id,
        archive_ref: sha256 + '.bin',
        sha256,
        size: BigInt(bytes.length),
        duplicate_of: id === 'copy' ? 'original' : null,
      }),
    };
    const archive = { readVerifiedArchive: async () => bytes };
    const plan = (id, profile = route) => planTest837(library, receipts, archive, id, profile);
    if (form === '837D') {
      await assert.rejects(plan('original'), /UNSUPPORTED_VERSION/);
      continue;
    }
    const result = await plan('original');
    assert.equal(result.status, 'planned');
    assert.deepEqual(
      result.claims.map((c) => [c.primary, ...c.remaining].map((t) => t.key)),
      expected,
    );
    assert.doesNotMatch(JSON.stringify(result), /SYN-|JORDAN|RILEY|EXAMPLE/);
    assert.deepEqual(await plan('copy'), {
      status: 'duplicate',
      receiptId: 'copy',
      original: 'original',
    });
    await assert.rejects(plan('original', { ...route, usage: 'P' }), /TEST_INBOUND_ONLY/);
    bytes[150] ^= 1;
    await assert.rejects(plan('original'), /CLAIM_ARCHIVE_MISMATCH/);
  }
});

test('transactions reset subscriber, patient and service context', () => {
  const first = source('dependent');
  const next = source('missing-biller')
    .split('~')
    .slice(2, -3)
    .join('~')
    .replace('ST*837*0001', 'ST*837*0002')
    .replace(/\*0001$/, '*0002');
  const combined = first.replace('GE*1*1', next + '~GE*2*1');
  const rows = parse(combined);
  assert.deepEqual(
    rows.map((row) => [row.transaction, row.dependent, tasks(row).primary.key]),
    [
      [1, true, 'submission/dependent'],
      [2, false, 'submission/provider'],
    ],
  );
});
test('an incomplete procedure cannot silently become a revenue-only service', () => {
  const broken = source('outpatient').replace('HC:99283', 'HC:');
  assert.equal(tasks(parse(broken)[0]).primary.key, 'submission/repair');
});
