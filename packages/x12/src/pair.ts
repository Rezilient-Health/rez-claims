import { inspectEnvelope } from './envelope.js';

// Restricted to the abbreviated generated examples. No uploads or partner transactions.
function cents(value?: string) {
  if (!value || !/^\d{1,9}(\.\d{1,2})?$/.test(value)) throw Error('Invalid test amount');
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export type ExamplePosition = {
  format: '837P' | '837I' | '835';
  document: number;
  segment: number;
  element: number;
  tag: string;
  value: string;
};

function read(text: string, inbound: boolean, document = 0) {
  const { segments, transactions } = inspectEnvelope(new TextEncoder().encode(text), {
    usage: 'T', versions: inbound ? ['005010X222A1','005010X223A2'] : ['005010X221A1'],
  });
  if (transactions !== 1 || segments[2]?.[1] !== (inbound ? '837' : '835'))
    throw Error('Expected one test transaction');
  let cursor = 3;
  const take = (tag: string, qualifier?: string) => {
    const row = segments[cursor++];
    if (!row || row[0] !== tag || (qualifier && row[1] !== qualifier)) throw Error('Unexpected test segment');
    return row;
  };
  const facility = segments[1]?.[8] === '005010X223A2';
  // Both indices use the positions shown to the reviewer, starting at one.
  const point = (segment: number, element: number): ExamplePosition => {
    const fields = segments[segment - 1]!;
    return { format: inbound ? (facility ? '837I' : '837P') : '835', document,
      segment, element, tag: fields[0]!, value: fields[element]! };
  };
  const payment = inbound ? undefined : cents(take('BPR')[2]);
  const paymentField = inbound ? undefined : point(cursor, 2);
  const trace = inbound ? undefined : take('TRN','1')[2];
  if (!inbound) take('N1','PR');
  const payer = inbound ? take('NM1','PR')[9] : take('REF','2U')[2];
  if (!inbound) take('N1','PE');
  if (!payer || (!inbound && !trace)) throw Error('Missing reference');
  const claims = [];
  do {
    const claim = take(inbound ? 'CLM' : 'CLP');
    const reference = point(cursor, 1);
    const paidField = inbound ? undefined : point(cursor, 4);
    if (!claim[1]) throw Error('Missing reference');
    const lines = new Map<string, {
      fields: ExamplePosition[]; code: string; date: string; revenue: string; billed: number; paid: number; costShare: number; adjusted: number;
    }>();
    while (segments[cursor]?.[0] !== 'SE' && (inbound || segments[cursor]?.[0] !== 'CLP')) {
      if (inbound) take('LX');
      const line = take(inbound ? (facility ? 'SV2' : 'SV1') : 'SVC');
      const fields = [point(cursor, facility ? 3 : 2)];
      if (!inbound) fields.push(point(cursor, 3));
      const code = line[facility ? 2 : 1];
      const date = inbound ? take('DTP','472')[3] : take('DTM','472')[2];
      const revenue = inbound ? (facility ? line[1] : '') : (line[4] ?? '');
      if (!code || !date || revenue === undefined) throw Error('Missing service details');
      let adjusted = 0, costShare = 0;
      while (!inbound && segments[cursor]?.[0] === 'CAS') {
        const cas = take('CAS');
        fields.push(point(cursor, 3));
        if (cas.length !== 4 || !cas[2]) throw Error('Unsupported adjustment');
        if (cas[1] === 'CO') adjusted += cents(cas[3]);
        else if (cas[1] === 'PR') costShare += cents(cas[3]);
        else throw Error('Unexpected adjustment group');
      }
      const id = take('REF','6R')[2];
      if (!id || lines.has(id)) throw Error('Missing or repeated service reference');
      lines.set(id, { fields, code, date, revenue, billed: cents(line[facility ? 3 : 2]),
        paid: inbound ? 0 : cents(line[3]), costShare, adjusted });
    }
    if (!lines.size) throw Error('Missing lines');
    claims.push({ reference, paidField, lines, payer, ref: claim[1], billed: cents(claim[inbound ? 2 : 3]),
      paid: inbound ? 0 : cents(claim[4]), costShare: inbound ? 0 : cents(claim[5]) });
  } while (!inbound && segments[cursor]?.[0] === 'CLP');
  return { claims, payment, paymentField, trace };
}

type Claim = ReturnType<typeof read>['claims'][number];

function compareClaim(source: Claim, result: Claim) {
  const issues: string[] = [];
  if (source.ref !== result.ref || source.payer !== result.payer)
    return { issues: ['Claim or payer reference differs. Confirm the correct remittance before comparing lines.'], evidence: null };
  if (source.lines.size !== result.lines.size || [...source.lines.keys()].some(k => !result.lines.has(k)))
    return { issues: ['Service references differ. Check the original line identifiers.'], evidence: null };
  const rows = [...source.lines].map(([id, line]) => {
    const r = result.lines.get(id)!;
    if (line.code !== r.code || line.date !== r.date || line.revenue !== r.revenue)
      issues.push(id + ' · Check the procedure, revenue code and service date.');
    if (line.billed !== r.billed) issues.push(id + ' · Billed amounts differ.');
    const difference = r.billed - r.adjusted - r.costShare - r.paid;
    if (difference) issues.push(id + ' · Check the payment and adjustments.');
    return { id, line, r, difference };
  });
  const sum = (key: 'paid' | 'billed' | 'costShare') => rows.reduce((total, { r }) => total + r[key], 0);
  if (source.billed !== result.billed || sum('billed') !== result.billed ||
      rows.reduce((total, { line }) => total + line.billed, 0) !== source.billed)
    issues.push('Check the claim charge against the line totals.');
  if (sum('costShare') !== result.costShare) issues.push('Patient responsibility differs from the line adjustments.');
  if (sum('paid') !== result.paid)
    issues.push('Check the reported payment against the claim and service lines.');
  return { issues, evidence: { rows, claim: source.ref, paid: result.paid } };
}

export function compareGeneratedPair(pair: { claim: string; remit: string }) {
  const source = read(pair.claim, true);
  const result = read(pair.remit, false);
  if (result.claims.length !== 1) throw Error('Expected a single remittance claim');
  const { issues, evidence } = compareClaim(source.claims[0]!, result.claims[0]!);
  if (evidence && result.payment !== evidence.paid)
    issues.push('Check the reported payment against the claim total.');
  return { issues, references: [source.claims[0]!.reference, result.claims[0]!.reference],
    payments: [result.paymentField!, result.claims[0]!.paidField!],
    evidence: evidence && { ...evidence, trace: result.trace, payment: result.payment! } };
}

// A match must be unique on both sides. Never break a tie by file order or charge.
export function compareGeneratedBatch(batch: { claims: string[]; remit: string }) {
  const sources = batch.claims.map((text, i) => read(text, true, i).claims[0]!);
  const { claims, payment, paymentField, trace } = read(batch.remit, false);
  const group = (items: Claim[]) => {
    const groups = new Map<string, Claim[]>();
    for (const claim of items) {
      const key = JSON.stringify([claim.payer, claim.ref]);
      const rows = groups.get(key) ?? [];
      rows.push(claim);
      groups.set(key, rows);
    }
    return groups;
  };
  const incoming = group(sources), outgoing = group(claims);
  const rows = [...new Set([...incoming.keys(), ...outgoing.keys()])].map(key => {
    const left = incoming.get(key) ?? [], right = outgoing.get(key) ?? [];
    const { ref, payer } = (left[0] ?? right[0])!;
    const comparison = left.length === 1 && right.length === 1
      ? compareClaim(left[0]!, right[0]!)
      : { issues: [left.length > 1 || right.length > 1
        ? 'Repeated reference. Confirm which submission and response belong together.'
        : !left.length ? 'No matching 837. Locate the original submission.'
        : 'Missing from this 835. Check for a separate remittance.'], evidence: null };
    return { ref, payer, references: [...left, ...right].map(c => c.reference), submitted: left.length, reported: right.length, ...comparison };
  });
  const total = claims.reduce((sum,c) => sum + c.paid, 0);
  if (!Number.isSafeInteger(total)) throw Error('Test total out of range');
  return { trace, payments: [paymentField!, ...claims.map(c => c.paidField!)], payment: payment!, total, rows, count: claims.length,
    balanced: total === payment && rows.every(row => !row.issues.length) };
}
