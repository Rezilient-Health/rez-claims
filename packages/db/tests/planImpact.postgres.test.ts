import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { PlanEvent } from '@rez-claims/contracts';
const { impact }: typeof import('../dist/planImpact.js') = await import(
  new URL('../../dist/planImpact.js', import.meta.url).href
);
const { planManager }: typeof import('../dist/planManager.js') = await import(
  new URL('../../dist/planManager.js', import.meta.url).href
);

const group = 'SYN-A',
  plan = 'SYN-P',
  start = '2026-01-01',
  end = '2026-12-31';
const personId = randomUUID(),
  target = randomUUID(),
  claim = randomUUID();
const recordedAt = '2025-10-01T00:00:00.000Z';
const enrollment = { personId, group, plan, start, end, recordedAt };
const draft: PlanEvent = {
  written: { authority: 'SYN-PLAN', source: 'SYN-EVIDENCE', received: '2025-09-30' },
  id: target,
  request: target,
  action: 'propose',
  actor: 'reviewer',
  at: recordedAt,
  version: 2,
  claim,
  revision: 1,
  batch: randomUUID(),
  line: {
    group,
    service: 'ZERO',
    reference: { plan, start, end, kind: 'BUNDLE', section: 'B', version: 'V2' },
  },
};
function fixture(id: string, person: string | null, dates = [start]) {
  return {
    id,
    person_id: person,
    batch_id: draft.batch,
    version: 1,
    claim_state: 'HELD',
    events: [] as { id: string; revision: number; amount: number; evidence_ref: string }[],
    payment_state: 'NONE',
    remit_state: 'NONE',
    canonical: {
      source: {
        receiptId: randomUUID(),
        sha256: '0'.repeat(64),
        interchange: '1',
        group: '1',
        transaction: '1',
        version: '1',
        claimSegment: 1,
      },
      type: '837P',
      claimReference: 'SYN-C',
      memberId: 'SYN-M',
      billingNpi: '0000000000',
      payerId: 'SYN-P',
      filingIndicator: 'CI',
      billType: null,
      billedCents: 300 * dates.length,
      lines: dates.map((serviceDate, i) => ({
        lineNo: i + 1,
        sourceSegment: i + 2,
        codeSystem: 'HC',
        code: 'ZERO',
        modifiers: [],
        revenueCode: null,
        serviceDate,
        billedCents: 300,
        units: '1',
      })),
    },
    review: {
      roster: randomUUID(),
      schedule: randomUUID(),
      eligible: true,
      lines: dates.map((serviceDate) => ({
        code: 'ZERO',
        units: '1',
        serviceDate,
        billed: 300,
        paid: 0,
        adjustment: 300,
      })),
      total: 0,
    },
  };
}

// The preview may only access a single read operation. No mutable delegate is available.
function reader(...claims: ReturnType<typeof fixture>[]) {
  return { local_claims: { findMany: async () => claims } } as unknown as Parameters<
    typeof impact
  >[0];
}
test('plan impact preserves dated line distinctions, isolates prior payments and detects changes', async () => {
  const other = randomUUID();
  const held = fixture(claim, personId);
  const additional = fixture(randomUUID(), personId, [end, '2027-01-01']);
  const paid = { ...fixture(randomUUID(), personId), payment_state: 'SETTLED' };
  const tx = reader(
    held,
    additional,
    paid,
    fixture(randomUUID(), other),
    fixture(randomUUID(), null),
  );
  const lib = {
    events: [draft],
    coverage: [enrollment, { ...enrollment, group: 'SYN-B', personId: other }],
  };
  const before = structuredClone([lib, held, additional, paid]);
  const result = await impact(tx, lib, target);
  assert.deepEqual(
    result.rows.map((r) => r.status),
    ['held', 'held', 'excluded', 'historical', 'excluded', 'unresolved'],
  );
  assert.deepEqual(
    result.rows.filter((r) => r.linked).map((r) => r.claim),
    [claim],
  );
  assert.equal(result.rows[1]?.payableCents, 0);
  assert.equal(result.rows[2]?.lineNo, 2);
  assert.equal(result.rows[4]?.group, 'SYN-B');
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.sources?.length, 1);
  const absent = await impact(tx, { ...lib, events: [{ ...draft, written: null }] }, target);
  assert.match(absent.conflicts.join(), /Missing dated source/);
  const changed = await impact(
    tx,
    { ...lib, events: [{ ...draft, written: { ...draft.written!, source: 'SYN-NEW' } }] },
    target,
  );
  assert.notEqual(changed.digest, result.digest);
  assert.deepEqual(result, await impact(tx, lib, target));
  assert.deepEqual([lib, held, additional, paid], before);
  additional.version++;
  assert.notEqual((await impact(tx, lib, target)).digest, result.digest);
  held.version++;
  assert.match((await impact(tx, lib, target)).conflicts.join(), /revision changed/);
});
test('ambiguous coverage, overlapping versions and duplicate publication are conflicts', async () => {
  const tx = reader(fixture(claim, personId));
  const ambiguous = await impact(
    tx,
    { events: [draft], coverage: [enrollment, { ...enrollment, group: 'SYN-B' }] },
    target,
  );
  assert.equal(ambiguous.rows[0]?.reason, 'Ambiguous enrollment');
  assert.ok(ambiguous.conflicts.length);
  const id = randomUUID();
  const prior: PlanEvent = {
    ...draft,
    id,
    request: id,
    version: 1,
    claim: null,
    batch: null,
    revision: null,
  };
  const publish: PlanEvent = { ...prior, id: randomUUID(), action: 'publish', actor: 'sandbox' };
  const lib = { events: [draft, prior, publish], coverage: [enrollment] };
  const same = await impact(tx, lib, target);
  assert.match(same.conflicts.join(), /Identical/);
  assert.equal(same.rows[0]?.currentVersion, 1);
  prior.line = { ...prior.line, reference: { ...prior.line.reference, end: '2026-06-01' } };
  assert.match((await impact(tx, lib, target)).conflicts.join(), /Overlapping/);
  await assert.rejects(impact(tx, lib, id), /STALE/);
});
test('plan impact refuses unscoped roles before database access', async () => {
  const manager = planManager({} as Parameters<typeof planManager>[0]);
  for (const role of ['admin', 'benefits', 'reviewer', 'finance'] as const)
    await assert.rejects(manager.planImpact(target, role), /FORBIDDEN/);
});

const { recheckHeldLines }: typeof import('../dist/planRecheck.js') = await import(
  new URL('../../dist/planRecheck.js', import.meta.url).href
);
test('publication rechecks each eligible held line once and refuses stale evidence before recording', async () => {
  const held = fixture(claim, personId);
  const additional = fixture(randomUUID(), personId, [start, end, '2027-01-01']);
  const paid = { ...fixture(randomUUID(), personId), payment_state: 'SETTLED' };
  const decision = randomUUID();
  const publication: PlanEvent = {
    ...draft,
    id: decision,
    action: 'publish',
    actor: 'sandbox',
    claim: null,
    batch: null,
    revision: null,
  };
  const lib = { events: [draft], coverage: [enrollment] };
  const snapshot = await impact(reader(held, additional, paid), lib, target);
  const calls: unknown[] = [];
  const tx = {
    $queryRaw: async (_sql: unknown, ids: string[]) => {
      assert.deepEqual(ids, [claim, additional.id]);
      return [held, additional];
    },
    local_plan_rechecks: { createMany: async (args: unknown) => { calls.push(args); return {count:3}; } },
  } as unknown as Parameters<typeof recheckHeldLines>[0];
  await assert.rejects(recheckHeldLines(tx, lib, snapshot, decision), /STALE/);
  lib.events.push(publication);
  additional.version++;
  await assert.rejects(recheckHeldLines(tx, lib, snapshot, decision), /STALE/);
  additional.version--;
  await assert.rejects(recheckHeldLines(tx, { ...lib, coverage: [] }, snapshot, decision), /STALE/);
  const person = { name: 'Alex Example', birthDate: '1990-01-01', sex: 'Male',
    address: '100 Example Lane, Sample City, NC 00000' };
  const original = held.canonical;
  const withGroup = (groupNumber: string) => ({ ...original, syntheticParties: {
    patient: person, subscriber: person, relationship: 'Self', subscriberId: 'SYN-SUB-1',
    payer: 'Example Health Plan', groupNumber,
  } });
  held.canonical = withGroup('SYN-GROUP-2');
  const mismatch = await impact(reader(held), { events: [draft], coverage: [enrollment] }, target);
  assert.equal(mismatch.rows[0]?.reason, 'Group conflict');
  assert.equal(mismatch.rows[0]?.status, 'unresolved');
  assert.ok(mismatch.conflicts.length);
  held.canonical = withGroup('SYN-GROUP-3');
  const changed = await impact(reader(held), { events: [draft], coverage: [enrollment] }, target);
  assert.notEqual(changed.digest, mismatch.digest);
  await assert.rejects(recheckHeldLines(tx, lib, snapshot, decision), /STALE/);
  assert.equal(calls.length, 0);
  held.canonical = original;
  const shortWrite = { ...tx, local_plan_rechecks: { createMany: async () => ({ count: 2 }) } };
  await assert.rejects(recheckHeldLines(shortWrite as unknown as typeof tx, lib, snapshot, decision), /STALE/);
  await recheckHeldLines(tx, lib, snapshot, decision);
  const finding = { decision, revision: 1, finding: 'BUNDLE' };
  assert.deepEqual(calls, [
    {
      data: [
        { ...finding, claim, line_no: 1 },
        { ...finding, claim: additional.id, line_no: 1 },
        { ...finding, claim: additional.id, line_no: 2 },
      ],
    },
  ]);
});

test('comparison preserves recorded cents, distinguishes missing pricing and binds the rate source', async () => {
  const held = fixture(claim, personId);
  const line = held.review.lines[0]!;
  line.paid = 125;
  line.adjustment = 175;
  held.review.total = 125;
  const read = () => impact(reader(held), { events: [draft], coverage: [enrollment] }, target);
  const snapshot = await read();
  const row = snapshot.rows[0]!;
  assert.equal(row.payableCents, 125);
  assert.equal(row.comparison?.afterCents, 125);
  assert.match(row.comparison!.nextCheck, /related visit/);
  held.review.schedule = randomUUID();
  assert.notEqual((await read()).digest, snapshot.digest);
  line.units = '2';
  const missing = (await read()).rows[0]!;
  assert.equal(missing.payableCents, null);
  assert.equal(missing.comparison?.afterCents, null);
  assert.match(missing.comparison!.nextCheck, /Verify the dated line/);
});
