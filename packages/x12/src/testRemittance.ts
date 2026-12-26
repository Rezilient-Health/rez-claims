import { fields, supportedBatch, supportedClaims, supportedService } from './remittanceScope.js';
import { checkTest835Output } from './remittanceReadback.js';

type TestLine = {
  reference: string;
  procedure: string;
  modifiers?: readonly string[];
  revenue?: string;
  date: string;
  units: number;
  billed: number;
  paid: number;
  contractual: number;
  responsibility: number;
};
type TestClaim = {
  reference: string;
  control: string;
  form: '837P' | '837I';
  payee: string;
  billed: number;
  paid: number;
  responsibility: number;
  lines: TestLine[];
};
export type TestRemittance = {
  control: string;
  trace: string;
  payee: string;
  amount: number;
  claims: TestClaim[];
};
type Profile = {
  enabled: true;
  revision: string;
  form: TestClaim['form'];
  payee: string;
  payment: {
    trace: string;
    cents: number;
    control: string;
    revision: string;
    claims: readonly TestClaim[];
  };
  approvedCopay?: {
    revision: string;
    claim: string;
    control: string;
    form: TestClaim['form'];
    payee: string;
    service: TestLine;
  }[];
};

const profileFields = fields<Profile>('enabled', 'revision', 'form', 'payee', 'payment', 'approvedCopay');
const allocationFields = fields<Profile['payment']>('trace', 'cents', 'control', 'revision', 'claims');
const approvalFields = fields<NonNullable<Profile['approvedCopay']>[number]>(
  'revision', 'claim', 'control', 'form', 'payee', 'service',
);

// The synthetic profile keeps the service components in their submitted order.
// Never shift a later modifier into an empty position or silently truncate it.
function procedureComposite(line: TestLine) {
  const modifiers = line.modifiers === undefined ? [] : line.modifiers;
  if (
    !Array.isArray(modifiers) ||
    modifiers.length > 4 ||
    new Set(modifiers).size !== modifiers.length ||
    Array.from(modifiers).some((m) => typeof m !== 'string' || !/^[A-Z0-9]{2}$/.test(m))
  )
    throw Error('SERVICE_EVIDENCE');
  return ['HC', line.procedure, ...modifiers].join(':');
}

function sameService(source: TestLine, line: TestLine) {
  return source.reference === line.reference &&
    source.date === line.date &&
    source.procedure === line.procedure &&
    procedureComposite(source) === procedureComposite(line) &&
    source.revenue === line.revenue &&
    source.units === line.units &&
    source.billed === line.billed &&
    source.paid === line.paid &&
    source.contractual === line.contractual &&
    source.responsibility === line.responsibility;
}

// The payment record is supplied independently by the test host. A balanced
// batch can still move cents or swap services without changing any claim total.
function verifyAllocation(batch: TestRemittance, profile: Profile) {
  const approved = profile.payment.claims;
  if (
    profile.payment.revision !== profile.revision ||
    !Array.isArray(approved) ||
    approved.length !== batch.claims.length
  )
    throw Error('ALLOCATION_MISMATCH');
  for (const [index, claim] of batch.claims.entries()) {
    const expected: TestClaim | undefined = approved[index];
    if (
      !expected ||
      expected.reference !== claim.reference ||
      expected.control !== claim.control ||
      expected.form !== claim.form ||
      expected.payee !== claim.payee ||
      expected.billed !== claim.billed ||
      expected.paid !== claim.paid ||
      expected.responsibility !== claim.responsibility ||
      !Array.isArray(expected.lines) ||
      expected.lines.length !== claim.lines.length
    )
      throw Error('ALLOCATION_MISMATCH');
    for (const [i, line] of claim.lines.entries()) {
      const source = expected.lines[i];
      if (!source || !sameService(source, line)) throw Error('ALLOCATION_MISMATCH');
    }
  }
}

// Deliberately abbreviated synthetic profile. Never emits payment instructions.
function ref(value: string) {
  if (typeof value !== 'string' || !/^SYN-[A-Z0-9-]{1,32}$/.test(value))
    throw Error('TEST_REFERENCE');
  return value;
}
function amount(n: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > 99999999999) throw Error('TEST_AMOUNT');
  return Math.floor(n / 100) + '.' + String(n % 100).padStart(2, '0');
}
function unique(values: Set<string>, value: string) {
  if (values.has(ref(value))) throw Error('DUPLICATE_REFERENCE');
  values.add(value);
}
export function buildTestRemittance(input: TestRemittance, authority?: Profile) {
  return prepareTestRemittance(input, authority).bytes;
}

// Use the checked snapshot for the archive key, review receipt and posting
// comparison. Never read those fields again from a caller's changing draft.
export function prepareTestRemittance(input: TestRemittance, authority?: Profile) {
  const batch = structuredClone(input);
  const profile = structuredClone(authority);
  if (
    profile?.enabled !== true ||
    !['837P', '837I'].includes(profile.form) ||
    batch.payee !== profile.payee ||
    !batch.claims.length ||
    batch.amount <= 0 ||
    typeof batch.control !== 'string' ||
    !/^[0-9]{9}$/.test(batch.control)
  )
    throw Error('TEST_SCOPE_REQUIRED');
  ref(profile.revision);
  if (
    !profile.payment ||
    profile.payment.trace !== batch.trace ||
    profile.payment.control !== batch.control ||
    profile.payment.cents !== batch.amount
  )
    throw Error('PAYMENT_EVIDENCE');
  if (!profileFields(profile) || !allocationFields(profile.payment) || !supportedBatch(batch) ||
      (Array.isArray(profile.payment.claims) && !supportedClaims(profile.payment.claims)))
    throw Error('UNSUPPORTED_OUTCOME');
  const rows = [
    'BPR*I*' + amount(batch.amount) + '*C*NON',
    'TRN*1*' + ref(batch.trace),
    'N1*PR*SAMPLE PLAN',
    'REF*2U*SYN-PLAN',
    'N1*PE*SAMPLE PROVIDER*XX*' + ref(batch.payee),
  ];
  const claims = new Set<string>(),
    controls = new Set<string>();
  const approvals = new Map<string, NonNullable<Profile['approvedCopay']>[number]>();
  for (const a of profile.approvedCopay ?? []) {
    if (ref(a.revision) !== profile.revision) throw Error('COPAY_AUTHORITY');
    if (!a.service || a.form !== profile.form || a.payee !== profile.payee)
      throw Error('COPAY_AUTHORITY');
    if (!approvalFields(a) || !supportedService(a.service)) throw Error('UNSUPPORTED_OUTCOME');
    const key = ref(a.claim) + '/' + ref(a.service.reference);
    if (approvals.has(key) || a.service.responsibility <= 0) throw Error('COPAY_AUTHORITY');
    amount(a.service.responsibility);
    approvals.set(key, a);
  }
  let payment = 0n;
  for (const c of batch.claims) {
    unique(claims, c.reference);
    unique(controls, c.control);
    if (c.form !== profile.form || c.payee !== batch.payee || !c.lines.length || c.paid <= 0)
      throw Error('CLAIM_SCOPE');
    rows.push(
      [
        'CLP',
        c.reference,
        '1',
        amount(c.billed),
        amount(c.paid),
        amount(c.responsibility),
        '',
        c.control,
      ].join('*'),
    );
    let billed = 0n,
      paid = 0n,
      responsibility = 0n;
    const lines = new Set<string>();
    for (const l of c.lines) {
      unique(lines, l.reference);
      const hb = c.form === '837I';
      if (
        typeof l.procedure !== 'string' ||
        !/^[A-Z0-9]{5}$/.test(l.procedure) ||
        (hb
          ? typeof l.revenue !== 'string' || !/^\d{4}$/.test(l.revenue)
          : l.revenue !== undefined) ||
        !Number.isSafeInteger(l.units) ||
        l.units < 1 ||
        l.units > 999999999 ||
        typeof l.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(l.date) ||
        !Number.isFinite(Date.parse(l.date)) ||
        new Date(l.date).toISOString().slice(0, 10) !== l.date
      )
        throw Error('SERVICE_EVIDENCE');
      const key = c.reference + '/' + l.reference;
      if (l.responsibility !== 0 && approvals.get(key)?.service.responsibility !== l.responsibility)
        throw Error('COPAY_AUTHORITY');

      for (const n of [l.billed, l.paid, l.contractual, l.responsibility]) amount(n);
      if (l.paid <= 0 || l.billed !== l.paid + l.contractual + l.responsibility)
        throw Error('LINE_BALANCE');
      rows.push(
        [
          'SVC',
          procedureComposite(l),
          amount(l.billed),
          amount(l.paid),
          l.revenue ?? '',
          l.units,
          '',
          l.units,
        ].join('*'),
        'DTM*472*' + l.date.replaceAll('-', ''),
      );
      if (l.contractual) rows.push('CAS*CO*45*' + amount(l.contractual));
      if (l.responsibility) rows.push('CAS*PR*3*' + amount(l.responsibility));
      rows.push('REF*6R*' + l.reference);
      billed += BigInt(l.billed);
      paid += BigInt(l.paid);
      responsibility += BigInt(l.responsibility);
    }
    if (
      billed !== BigInt(c.billed) ||
      paid !== BigInt(c.paid) ||
      responsibility !== BigInt(c.responsibility)
    )
      throw Error('CLAIM_BALANCE');
    payment += paid;
  }
  if (payment !== BigInt(batch.amount)) throw Error('PAYMENT_BALANCE');
  verifyAllocation(batch, profile);
  // A corrected allocation can reuse the original line ID and copay amount.
  // Compare with the separate Benefits snapshot before emitting any bytes.
  for (const claim of batch.claims) {
    for (const line of claim.lines) {
      if (!line.responsibility) continue;
      const key = claim.reference + '/' + line.reference;
      const approval = approvals.get(key);
      if (!approval || approval.control !== claim.control || !sameService(approval.service, line))
        throw Error('COPAY_AUTHORITY');
      approvals.delete(key);
    }
  }
  if (approvals.size) throw Error('COPAY_AUTHORITY');
  const text = [
    [
      'ISA',
      '00',
      ' '.repeat(10),
      '00',
      ' '.repeat(10),
      'ZZ',
      'SYN-REZ'.padEnd(15),
      'ZZ',
      'SYN-PARTNER'.padEnd(15),
      '261218',
      '1200',
      '^',
      '00501',
      batch.control,
      '0',
      'T',
      ':',
    ].join('*'),
    'GS*HP*SYN-CLAIMS*SYN-INBOX*20261218*1200*1*X*005010X221A1',
    'ST*835*0001',
    ...rows,
    'SE*' + (rows.length + 2) + '*0001',
    'GE*1*1',
    'IEA*1*' + batch.control,
    '',
  ].join('~');
  const bytes = new TextEncoder().encode(text);
  const locations = checkTest835Output(bytes, {
    control: profile.payment.control,
    trace: profile.payment.trace,
    amount: profile.payment.cents,
    payee: profile.payee,
    claims: profile.payment.claims,
  });
  return { bytes, batch, locations, revision: profile.revision, form: profile.form };
}
