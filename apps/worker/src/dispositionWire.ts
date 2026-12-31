import type { ReviewedClaim, RemittanceAuthority } from '@rez-claims/contracts';
import { reconcileDisposition } from '@rez-claims/domain';
import { inspectEnvelope } from '@rez-claims/x12';

// Offline profile. Positive traces represent separately issued synthetic checks.
// Nothing in this transaction instructs a bank to send funds.
export function writeDisposition835(a: RemittanceAuthority, claims: readonly ReviewedClaim[]) {
  const p = a.policy.edi.profile;
  const date = a.date.replaceAll('-', '');
  const money = (n: number) => Math.floor(n / 100) + '.' + String(n % 100).padStart(2, '0');
  const body = [
    [
      'BPR',
      a.amount ? 'I' : 'H',
      money(a.amount),
      'C',
      a.amount ? 'CHK' : 'NON',
      ...Array(11).fill(''),
      date,
    ].join('*'),
    'TRN*1*' + a.trace + '*1000000000',
    'REF*EV*' + p.partnerGs,
    'DTM*405*' + date,
    'N1*PR*TEST PLAN',
    'N3*1 TEST STREET',
    'N4*TEST CITY*NC*27601',
    'REF*2U*' + a.payer,
    'PER*CX*TEST SUPPORT*TE*2025550100',
    'N1*PE*TEST PROVIDER*XX*' + a.payee,
    'LX*1',
  ];
  for (const claim of claims) {
    const { services } = reconcileDisposition(claim);
    body.push(
      [
        'CLP',
        claim.reference,
        '1',
        money(claim.billed),
        money(claim.paid),
        claim.member ? money(claim.member) : '',
        'CI',
        claim.control,
      ].join('*'),
      'NM1*QC*1*EXAMPLE*TEST',
    );
    for (const { line: l, reasons } of services) {
      body.push(
        [
          'SVC',
          ['HC', l.procedure, ...l.modifiers].join(':'),
          money(l.billed),
          money(l.result.paid),
          l.revenue,
          l.units,
        ].join('*'),
        'DTM*472*' + l.date.replaceAll('-', ''),
      );
      for (const r of reasons) body.push('CAS*' + r.code.replace(':', '*') + '*' + money(r.cents));
      body.push('REF*6R*' + l.reference);
      if (l.result.kind === 'excluded') body.push('LQ*HE*' + l.result.remark);
    }
  }
  const parts = [
    [
      'ISA',
      '00',
      ' '.repeat(10),
      '00',
      ' '.repeat(10),
      'ZZ',
      p.rezIsa.padEnd(15),
      'ZZ',
      p.partnerIsa.padEnd(15),
      date.slice(2),
      '1200',
      '^',
      '00501',
      a.control,
      '0',
      'T',
      ':',
    ].join('*'),
    ['GS', 'HP', p.rezGs, p.partnerGs, date, '1200', '1', 'X', '005010X221A1'].join('*'),
    'ST*835*0001',
    ...body,
    'SE*' + (body.length + 2) + '*0001',
    'GE*1*1',
    'IEA*1*' + a.control,
  ];
  return new TextEncoder().encode(parts.join('~') + '~');
}

// Re-read each position, reason and amount against the reviewed claim.
// Recompute balances from the wire separately from the domain calculation.
export function readDisposition835(
  bytes: Uint8Array,
  a: RemittanceAuthority,
  claims: readonly ReviewedClaim[],
) {
  const { segments, component, element, terminator, repetition } = inspectEnvelope(bytes, {
    usage: 'T',
    versions: ['005010X221A1'],
  });
  function check(ok: unknown): asserts ok {
    if (!ok) throw Error('REMITTANCE_EVIDENCE_MISMATCH');
  }
  check(component === ':' && element === '*' && terminator === '~' && repetition === '^');
  let cursor = 0;
  function take(...expected: (number | string)[]) {
    const row = segments[cursor++];
    check(row && row.length === expected.length);
    let sum = 0;
    expected.forEach((field, i) => {
      const text = row[i]!;
      if (typeof field === 'string') check(text === field);
      else {
        check(/^(0|[1-9]\d{0,8})\.\d\d$/.test(text));
        const cents = Number(text.replace('.', ''));
        check(field === cents);
        sum += cents;
      }
    });
    return sum;
  }
  const p = a.policy.edi.profile;
  const date = a.date.replaceAll('-', '');
  take(
    'ISA',
    '00',
    '          ',
    '00',
    '          ',
    'ZZ',
    p.rezIsa.padEnd(15),
    'ZZ',
    p.partnerIsa.padEnd(15),
    date.slice(2),
    '1200',
    '^',
    '00501',
    a.control,
    '0',
    'T',
    ':',
  );
  take('GS', 'HP', p.rezGs, p.partnerGs, date, '1200', '1', 'X', '005010X221A1');
  take('ST', '835', '0001');
  const total = take(
    'BPR',
    a.amount > 0 ? 'I' : 'H',
    a.amount,
    'C',
    a.amount > 0 ? 'CHK' : 'NON',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    date,
  );
  take('TRN', '1', a.trace, '1000000000');
  take('REF', 'EV', p.partnerGs);
  take('DTM', '405', date);
  take('N1', 'PR', 'TEST PLAN');
  take('N3', '1 TEST STREET');
  take('N4', 'TEST CITY', 'NC', '27601');
  take('REF', '2U', a.payer);
  take('PER', 'CX', 'TEST SUPPORT', 'TE', '2025550100');
  take('N1', 'PE', 'TEST PROVIDER', 'XX', a.payee);
  take('LX', '1');
  const locations = [];
  let net = 0;
  for (const c of claims) {
    const start = cursor + 1;
    take('CLP', c.reference, '1', c.billed, c.paid, c.member || '', 'CI', c.control);
    take('NM1', 'QC', '1', 'EXAMPLE', 'TEST');
    let member = 0,
      paid = 0,
      billed = 0;
    for (const l of c.lines) {
      const service = cursor + 1;
      const r = l.result;
      take(
        'SVC',
        'HC:' + l.procedure + l.modifiers.map((m) => ':' + m).join(''),
        l.billed,
        r.paid,
        l.revenue,
        String(l.units),
      );
      take('DTM', '472', l.date.replaceAll('-', ''));
      let reduction = 0,
        share = 0;
      if (r.kind === 'excluded') {
        reduction = take('CAS', 'CO', '96', l.billed);
      } else {
        if (l.billed > r.allowed) reduction = take('CAS', 'CO', '45', l.billed - r.allowed);
        if (r.deductible) share += take('CAS', 'PR', '1', r.deductible);
        if (r.coinsurance) share += take('CAS', 'PR', '2', r.coinsurance);
        if (r.copay) share += take('CAS', 'PR', '3', r.copay);
      }
      take('REF', '6R', l.reference);
      if (r.kind === 'excluded') take('LQ', 'HE', 'N130');
      check(l.billed === r.paid + share + reduction);
      member += share;
      paid += r.paid;
      billed += l.billed;
      locations.push({ claim: start, service, last: cursor, reference: l.reference });
    }
    check(member === c.member && paid === c.paid && billed === c.billed);
    net += paid;
  }
  check(net === total && claims.length > 0);
  take('SE', String(cursor - 1), '0001');
  take('GE', '1', '1');
  take('IEA', '1', a.control);
  check(cursor === segments.length);
  return { amount: net, locations };
}
