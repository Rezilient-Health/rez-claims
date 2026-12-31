import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareContract } from '@rez-claims/domain';
const period = { start: '2026-01-01', end: '2026-12-31' };
const fraction = ' (percentage fraction)';
const row = (section, row, ...fields) => ({ sheet: 'Synthetic', section, row, fields, flags: [] });
function fixture(setting = 'PB') {
  const source = {
    format: 'schedule-review-v1',
    sources: ['a'.repeat(64), 'b'.repeat(64)],
    rows: [
      row('Professional', 2, '99213', '', 'Office', '10.005', '8.125'),
      row('Professional', 3, '99213', '26', 'Read', '7.25', '6'),
      row(
        'Professional',
        4,
        '00300',
        '',
        'Anesthesia',
        'Anesthesia Conversion Factor',
        'Anesthesia Conversion Factor',
      ),
      row('OP', 2, '', 'OP', 'ED', 'Per Visit', '', '125'),
      row('OP', 3, '', 'OP', 'Observation', 'Per Case', '', '225'),
      row('OP', 4, '', 'OP', 'Surgery', 'POC Per Case', '', '0.425' + fraction),
      row('OP', 5, '', 'OP', 'Other', 'POC', '', '0.325' + fraction),
      row('OP', 6, '', 'OP', 'Benchmark', '% of Medicare', '', '1.2' + fraction),
      row('ASP', 7, 'J0001', 'Synthetic drug', '3.005'),
      row('IP', 2, '', 'IP', 'Base Rate', '', '', '500'),
      row('IP', 3, '', 'IP', 'Delivery', 'Per Case', '', '1000'),
      row('IP', 4, '', 'IP', 'Extra days', 'Per Diem', '', '120'),
      row('IP', 5, '', 'IP', 'Rehab', 'Per Diem', '', '250'),
      row('IP', 6, '', 'IP', 'Nursery', 'Per Diem', '', '350'),
      row('IP', 7, '', 'IP', 'Stop Loss Threshold', '', '', '3000'),
      row('IP', 8, '', 'IP', 'Stop Loss POC', '', '', '0.65' + fraction),
    ],
  };
  const scope = {
    organization: 'SYN-O',
    group: 'SYN-G',
    plan: 'SYN-P',
    setting,
    schedule: 'SYN-S',
    revision: 'SYN-R',
    planRevision: 'SYN-B',
  };
  const t = {
    ...scope,
    ...period,
    sourceHashes: [...source.sources],
    rounding: 'extended-half-up',
    aboveBilled: 'hold',
    rules: [],
    stopLoss: 'disabled',
    benefits: { individual: 0, family: 0, memberBps: 0, hsa: false },
  };
  const c = {
    ...scope,
    claim: 'SYN-CLAIM',
    member: 'Subscriber',
    opening: [{ year: 2026, Subscriber: 0, Dependent: 0 }],
    lines: [],
  };
  function add(code, method, patch = {}, rank = 1) {
    const match = {
      site: setting === 'PB' ? '11' : setting === 'OP' ? '13' : '11',
      code,
      modifiers: [],
      drg: '',
      revenue: '',
      ...patch,
    };
    const line = c.lines.length + 1;
    c.lines.push({
      ...match,
      line,
      date: '2026-02-01',
      billed: 200000,
      units: 1,
      basis: 'units',
      carveOut: method.kind === 'asp',
    });
    t.rules.push({ ...match, ...period, id: 'SYN-' + line, method, rank, fallback: false });
    return c.lines.at(-1);
  }
  function run() {
    const result = compareContract(t, c, source);
    assert.equal(result.paymentAllowed, false);
    if (result.status === 'comparison') {
      assert.equal(result.billed, result.adjusted + result.member + result.payable);
      assert.equal(result.allowed, result.member + result.payable);
      for (const line of result.lines)
        assert.equal(line.billed, line.adjusted + line.member + line.payable);
    }
    return result;
  }
  return { t, c, source, run, add };
}
const office = { kind: 'professional', row: 2, column: 'office' };
test('Professional exact decimal, place of service, combinations and explicit lesser-of', () => {
  const { add, run, c, t } = fixture();
  const line = add('99213', office);
  line.units = 3;
  assert.equal(run().allowed, 3002);
  t.rounding = 'unit-half-up';
  assert.equal(run().allowed, 3003);
  t.rules[0].method = { ...office, column: 'facility' };
  t.rules[0].site = '22';
  assert.equal(run().reason, 'Missing rate');
  line.site = '22';
  assert.equal(run().allowed, 2439);
  line.modifiers = ['26', '59'];
  assert.equal(run().reason, 'Missing rate');
  t.rules[0].method.row = 3;
  t.rules[0].modifiers = ['26', '59'];
  assert.equal(run().allowed, 1800);
  c.lines[0].billed = 1500;
  assert.equal(run().status, 'held');
  t.aboveBilled = 'lesser';
  assert.equal(run().allowed, 1500);
});
test('Professional policy, source, scope and date uncertainty withhold totals', () => {
  for (const mutate of [
    (f) => (f.t.rounding = null),
    (f) => (f.t.planRevision = 'SYN-OLD'),
    (f) => (f.c.group = 'SYN-OTHER'),
    (f) => (f.t.rules[0].start = '2026-02-02'),
    (f) => (f.t.end = '2026-01-31'),
    (f) => f.source.sources.reverse(),
    (f) => f.source.rows.push(f.source.rows[0]),
    (f) => (f.source.rows[0].flags = ['Excel error']),
    (f) => f.t.rules.push({ ...f.t.rules[0], id: 'SYN-SECOND' }),
    (f) => (f.c.opening = []),
    (f) => (f.c.lines[0].units = -1),
    (f) => f.add('99214', office),
    (f) => (f.source.rows[0].fields[3] = ''),
  ]) {
    const f = fixture();
    f.add('99213', office);
    mutate(f);
    assert.equal(f.run().status, 'held', String(mutate));
    assert.equal(f.run().allowed, undefined);
  }
});
test('Zero allowance, absent rate and zero plan payment are distinct holds', () => {
  const { source, add, run, t } = fixture();
  add('99213', office);
  source.rows[0].fields[3] = '0';
  assert.equal(run().lines[0].allowed, 0);
  assert.equal(run().reason, 'Verify zero allowance');
  source.rows[0].fields[3] = '10';
  t.benefits.individual = t.benefits.family = 1000;
  assert.equal(run().reason, 'Verify zero payment');
  assert.equal(run().member, 1000);
  t.rules[0].method = { ...office, row: 100 };
  assert.equal(run().reason, 'Verify unique source row');
});
test('Anesthesia needs explicit conversion inputs and complete time units', () => {
  const { add, run } = fixture();
  const l = add('00300', {
    kind: 'anesthesia',
    row: 4,
    baseUnits: 3,
    minutesPerUnit: 15,
    conversionCents: 1200,
    source: 'SYN-AN',
  });
  l.basis = 'minutes';
  l.units = 35;
  assert.equal(run().status, 'held');
  l.units = 45;
  assert.equal(run().allowed, 7200);
});
test('One encounter ranks observation over ED and surgery over observation, preserving drug carve-outs', () => {
  const { add, run, t } = fixture('OP');
  add('99283', { kind: 'visit', row: 2 }, { revenue: '0450' }, 3);
  assert.equal(run().allowed, 12500);
  add('G0378', { kind: 'case', row: 3 }, { revenue: '0762' }, 2);
  assert.equal(run().allowed, 22500);
  add('A0001', { kind: 'encounter-percent', row: 4 }, { revenue: '0360' }, 1);
  assert.equal(run().allowed, 255000);
  const drug = add('J0001', { kind: 'asp', row: 7, unitsPerDose: 2, ...period }, { revenue: '0636' });
  drug.units = 3;
  assert.equal(run().allowed, 256803);
  assert.deepEqual(
    run().lines.map((l) => l.allowed),
    [85000, 85000, 85000, 1803],
  );
  t.rules[3].method.end = '2026-01-01';
  assert.equal(run().reason, 'Verify ASP dates');
  t.rules.pop();
  assert.equal(run().reason, 'Missing rate');
});
test('No double payment on repeat visit lines, equal-rank competing visits hold', () => {
  const { add, run, c } = fixture('OP');
  add('99283', { kind: 'visit', row: 2 });
  c.lines.push({ ...c.lines[0], line: 2 });
  assert.equal(run().allowed, 12500);
  add('G0378', { kind: 'case', row: 3 });
  assert.equal(run().reason, 'Confirm encounter precedence');
});
test('Dated Medicare benchmark and scoped All Other include no excluded component', () => {
  const { add, run, t } = fixture('OP');
  add('G0001', { kind: 'medicare', row: 6, source: 'SYN-MED', benchmarkCents: 2500, ...period });
  add('G0002', { kind: 'line-percent', row: 5 }).billed = 10001;
  t.rules[1].fallback = true;
  assert.equal(run().allowed, 6250);
  t.rules[0].method.start = '2026-03-01';
  assert.equal(run().reason, 'Verify Medicare dates');
  t.rules.push({ ...t.rules[1], id: 'SYN-X', fallback: false, method: { kind: 'exclude' } });
  assert.match(run().reason, /Excluded/);
});
test('Case plus extra days, whole eligible charge stop-loss strictly above threshold', () => {
  const { add, run, c, t } = fixture('IP');
  const l = add('', { kind: 'stay', row: 3, includedDays: 3, extraDayRow: 4 }, { drg: '796' });
  assert.equal(run().status, 'held');
  c.days = 3;
  assert.equal(run().allowed, 100000);
  c.days = 5;
  assert.equal(run().allowed, 124000);
  t.stopLoss = { thresholdRow: 7, percentRow: 8 };
  l.billed = 300000;
  assert.equal(run().allowed, 124000);
  l.billed = 300001;
  assert.equal(run().allowed, 195001);
  assert.equal(run().evidence.basis, 'whole-claim');
});
test('DRG weight, per diem rehab and nursery acuity', () => {
  const f = fixture('IP');
  f.add('', { kind: 'drg', row: 2, weightMillionths: 1250000, source: 'SYN-DRG' }, { drg: '945' });
  assert.equal(f.run().allowed, 62500);
  const g = fixture('IP');
  const a = g.add('', { kind: 'per-diem', row: 5 }, { drg: '945' });
  a.units = 2;
  a.basis = 'days';
  assert.equal(g.run().allowed, 50000);
  const h = fixture('IP');
  const b = h.add('', { kind: 'per-diem', row: 6 }, { revenue: '0174' });
  b.units = 3;
  b.basis = 'days';
  assert.equal(h.run().allowed, 105000);
});
test('Member share uses dated balances and survives out-of-order lines', () => {
  const { add, run, t, c } = fixture();
  add('99213', office).date = '2026-02-02';
  c.lines.push({ ...c.lines[0], line: 2, date: '2026-01-01' });
  t.benefits = { individual: 1000, family: 3000, memberBps: 2000, hsa: true };
  c.opening[0].Subscriber = 500;
  const result = run();
  assert.equal(result.allowed, 2002);
  assert.equal(result.member, 800);
  assert.deepEqual(
    result.lines.map((l) => l.member),
    [200, 600],
  );
  assert.equal(result.payable, 1202);
});
test('Encounter pricing cannot absorb zero terms or a separate visit', () => {
  const f = fixture('OP');
  f.add('99283', { kind: 'visit', row: 2 });
  const line = f.add('G0378', { kind: 'case', row: 3 }, { revenue: '0762' }, 2);
  line.date = '2026-02-02';
  assert.equal(f.run().reason, 'Verify separate visits');
  line.date = '2026-02-01';
  f.source.rows[4].fields[5] = '0';
  assert.equal(f.run().reason, 'Verify zero allowance');
});
test('Stay days must be distinct and inside the contract with a consistent DRG', () => {
  const f = fixture('IP');
  const a = f.add('', { kind: 'per-diem', row: 5 }, { drg: '945' });
  a.units = 2;
  a.basis = 'days';
  const b = { ...a, line: 2, date: '2026-02-02' };
  f.c.lines.push(b);
  assert.equal(f.run().reason, 'Verify overlapping stay dates');
  b.date = '2026-12-31';
  assert.equal(f.run().reason, 'Verify contract period');
  b.date = '2026-02-03';
  assert.equal(f.run().allowed, 100000);
  b.drg = '946';
  f.t.rules.push({ ...f.t.rules[0], drg: '946', id: 'SYN-D' });
  assert.equal(f.run().reason, 'Verify principal DRG');
});
test('One zero payable line retains the hold despite a positive claim total', () => {
  const f = fixture();
  f.add('99213', office);
  f.c.lines.push({ ...f.c.lines[0], line: 2 });
  f.t.benefits.individual = f.t.benefits.family = 1001;
  assert.equal(f.run().payable, 1001);
  assert.equal(f.run().reason, 'Verify zero payment');
});
