import { inspectEnvelope } from './envelope.js';

// Restricted to the abbreviated generated examples. No uploads or partner transactions.
function validReference(value?: string): value is string {
  return !!value && value === value.trim();
}

function cents(value?: string) {
  if (!value || !/^\d{1,9}(\.\d{1,2})?$/.test(value)) throw Error('Invalid test amount');
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

// This exercise only represents whole submitted units. Never infer a missing
// original quantity from paid units or round an unsupported fractional value.
function units(value?: string) {
  if (!value || !/^[1-9]\d{0,8}$/.test(value)) throw Error('Unsupported test units');
  return Number(value);
}

function serviceDate(value?: string) {
  if (!value || !/^\d{8}$/.test(value)) throw Error('Invalid service date');
  const iso = value.slice(0,4) + '-' + value.slice(4,6) + '-' + value.slice(6);
  const date = new Date(iso + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== iso)
    throw Error('Invalid service date');
  return iso;
}

export type ExamplePosition = {
  format: '837P' | '837I' | '835';
  document: number;
  segment: number;
  element: number;
  tag: string;
  value: string;
};

type Conflict = { point: ExamplePosition; message: string; line?: string };

// Only these fixture lines and reasons are defined by the sample. Never infer
// responsibility from a matching amount or use this table for a partner file.
const sampleReasons = new Map([
  ['SYN-P-A', ['CO/45']], ['SYN-I-A', ['CO/45', 'PR/3']],
  ['SYN-I-B', ['CO/45']], ['SYN-Z-A', ['PR/1']],
]);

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
  const header: Conflict[] = [];
  if (!inbound) {
    for (const [field, expected, message] of [
      [1, 'I', 'Expected a remittance information notice. Check payment handling.'],
      [3, 'C', 'Expected a credit. Confirm the payment direction with Finance.'],
      [4, 'NON', 'The sample carries no payment instruction. Verify the payment method.'],
    ] as const) {
      const position = point(cursor, field);
      if (!validReference(position.value)) throw Error('Missing payment instructions');
      if (position.value !== expected) header.push({point: position, message});
    }
  }
  const trace = inbound ? undefined : take('TRN','1')[2];
  function party(role: '85' | 'PE' | 'IL' | 'QC' | 'PR') {
    const payee = role === 'PE';
    const row = take(payee ? 'N1' : 'NM1', role);
    const element = payee ? 4 : 9;
    const person = role === 'IL' || role === 'QC';
    const qualifier = person ? 'MI' : role === 'PR' ? 'PI' : 'XX';
    if ((!payee && row[2] !== (person ? '1' : '2')) || row[element - 1] !== qualifier ||
        !row[element]?.trim() || row[element] !== row[element]?.trim())
      throw Error('Missing or unsupported test party identifier');
    return point(cursor, element);
  }
  function submittedParties() {
    take('BHT');
    take('NM1','41');
    take('NM1','40');
    const billing = take('HL','1');
    const provider = party('85');
    const insured = take('HL','2');
    const coverage = take('SBR','P');
    const self = coverage[2] === '18';
    if (billing[2] || billing[3] !== '20' || billing[4] !== '1' ||
        insured[2] !== '1' || insured[3] !== '22' || insured[4] !== (self ? '0' : '1') ||
        (!self && coverage[2] !== '')) throw Error('Unsupported test hierarchy');
    const subscriber = party('IL');
    take('DMG');
    const payer = party('PR').value;
    let patient = subscriber;
    if (!self) {
      const dependent = take('HL','3');
      if (dependent[2] !== '2' || dependent[3] !== '23' || dependent[4] !== '0')
        throw Error('Unsupported test hierarchy');
      take('PAT','19');
      patient = party('QC');
      take('DMG');
      if (patient.value === subscriber.value) throw Error('Ambiguous test dependent');
    }
    return { provider, subscriber, patient, self, payer };
  }
  const submitted = inbound ? submittedParties() : undefined;
  if (!inbound) take('N1','PR');
  const payer = submitted?.payer ?? take('REF','2U')[2];
  const provider = submitted?.provider ?? party('PE');
  if (!validReference(payer) || (!inbound && !validReference(trace))) throw Error('Missing reference');
  const claims = [];
  do {
    const claim = take(inbound ? 'CLM' : 'CLP');
    const reference = point(cursor, 1);
    const charge = point(cursor, inbound ? 2 : 3);
    const paidField = inbound ? undefined : point(cursor, 4);
    if (!validReference(claim[1])) throw Error('Missing reference');
    const conflicts: Conflict[] = [];
    if (!inbound && claim[2] !== '1') {
      if (!validReference(claim[2])) throw Error('Missing claim status');
      conflicts.push({ point: point(cursor, 2), message:
        'Expected primary processing. Check the claim status before using the reported payment.' });
    }
    const patient = submitted?.patient ?? party('QC');
    const subscriber = submitted?.subscriber ?? party('IL');
    const lines = new Map<string, {
      units: number | undefined; paidUnits: number | undefined;
      serviceFields: ExamplePosition[];
      fields: ExamplePosition[]; code: string; date: string; revenue: string; billed: number; paid: number; costShare: number; adjusted: number;
    }>();
    while (segments[cursor]?.[0] !== 'SE' && (inbound || segments[cursor]?.[0] !== 'CLP')) {
      const serviceFields: ExamplePosition[] = [];
      if (inbound) {
        if (take('LX')[1] !== String(lines.size + 1)) throw Error('Invalid service sequence');
        serviceFields.push(point(cursor, 1));
      }
      const line = take(inbound ? (facility ? 'SV2' : 'SV1') : 'SVC');
      const fields = [point(cursor, facility ? 3 : 2)];
      if (!inbound) fields.push(point(cursor, 3));
      const code = line[facility ? 2 : 1];
      const revenue = inbound ? (facility ? line[1] : '') : (line[4] ?? '');
      if (!code || !/^HC:[A-Z0-9]{5}(:[A-Z0-9]{2}){0,4}$/.test(code) || revenue === undefined ||
          ((facility || revenue) && !/^\d{4}$/.test(revenue))) throw Error('Unsupported service details');
      const modifiers = code.split(':').slice(2);
      if (new Set(modifiers).size !== modifiers.length) throw Error('Unsupported service details');
      serviceFields.push(point(cursor, facility ? 2 : 1));
      if (revenue) serviceFields.push(point(cursor, inbound ? 1 : 4));
      const quantity = facility ? 5 : 4;
      if (inbound && line[quantity - 1] !== 'UN') throw Error('Unsupported unit type');
      if (inbound) serviceFields.push(point(cursor, quantity - 1), point(cursor, quantity));
      else for (const element of [7,5]) if (line[element]) serviceFields.push(point(cursor, element));
      const original = inbound ? units(line[quantity]) : line[7] ? units(line[7]) : undefined;
      const paidUnits = !inbound && line[5] ? (line[5] === '0' ? 0 : units(line[5])) : undefined;
      const when = take(inbound ? 'DTP' : 'DTM', '472');
      if (inbound && when[2] !== 'D8') throw Error('Unsupported service date format');
      const date = serviceDate(when[inbound ? 3 : 2]);
      serviceFields.push(point(cursor, inbound ? 3 : 2));
      const reasons: {group: ExamplePosition; reason: ExamplePosition}[] = [];
      let adjusted = 0, costShare = 0;
      while (!inbound && segments[cursor]?.[0] === 'CAS') {
        const cas = take('CAS');
        fields.push(point(cursor, 3));
        if (cas.length !== 4 || !cas[2]) throw Error('Unsupported adjustment');
        reasons.push({group: point(cursor, 1), reason: point(cursor, 2)});
        if (cas[1] === 'CO') adjusted += cents(cas[3]);
        else if (cas[1] === 'PR') costShare += cents(cas[3]);
        else throw Error('Unexpected adjustment group');
      }
      const id = take('REF','6R')[2];
      if (!validReference(id) || lines.has(id)) throw Error('Missing or repeated service reference');
      serviceFields.push(point(cursor, 2));
      if (!inbound) {
        const expected = sampleReasons.get(id);
        const remaining = new Set(expected);
        for (const {group, reason} of reasons) {
          if (!remaining.delete(group.value + '/' + reason.value)) {
            const target = expected?.find(code => code.startsWith(group.value + '/'));
            const label = group.value === 'PR' ? 'patient responsibility' : 'contractual adjustment';
            conflicts.push({ point: target ? reason : group, line: id,
              message: id + ' · Reported ' + group.value + '/' + reason.value + ' for ' + label +
                '. ' + (target && remaining.has(target) ? 'The sample expects ' + target + '.' :
                  'This adjustment is outside the sample allocation.') });
          }
        }
        if (!expected || reasons.length < expected.length)
          conflicts.push({ point: point(cursor, 2), line: id, message: id + ' · Check the expected adjustments for this service.' });
      }
      lines.set(id, { fields, serviceFields, units: original, paidUnits, code, date, revenue, billed: cents(line[facility ? 3 : 2]),
        paid: inbound ? 0 : cents(line[3]), costShare, adjusted });
    }
    if (!lines.size) throw Error('Missing lines');
    claims.push({ conflicts, reference, charge, paidField, lines, payer, provider, patient, subscriber, self: submitted?.self, ref: claim[1], billed: cents(claim[inbound ? 2 : 3]),
      paid: inbound ? 0 : cents(claim[4]), costShare: inbound ? 0 : cents(claim[5]) });
  } while (!inbound && segments[cursor]?.[0] === 'CLP');
  return { header, claims, payment, paymentField, trace };
}

type Claim = ReturnType<typeof read>['claims'][number];

function compareClaim(source: Claim, result: Claim) {
  const issues: string[] = [];
  if (source.ref !== result.ref || source.payer !== result.payer)
    return { issues: ['Claim or payer reference differs. Confirm the correct remittance before comparing lines.'], parties: null, evidence: null };
  // Direct billing is a property of this generated example only. Never infer a
  // provider/payee crosswalk or choose a dependent by subscriber ID alone.
  const checks = (['provider', 'subscriber', 'patient'] as const).map(role => ({
    role, submitted: source[role], reported: result[role], matches: source[role].value === result[role].value,
  }));
  const parties = { checks, self: source.self === true, claim: source.ref };
  if (checks.some(check => !check.matches))
    return { issues: ['Identity review needed. Service comparison is on hold.'], parties, evidence: null };
  if (source.lines.size !== result.lines.size || [...source.lines.keys()].some(k => !result.lines.has(k)))
    return { issues: ['Service references differ. Check the original line identifiers.'], parties, evidence: null };
  issues.push(...result.conflicts.map(c => c.message));
  const rows = [...source.lines].map(([id, line]) => {
    const r = result.lines.get(id)!;
    const focus = new Set<string>();
    if (line.units !== r.units) {
      issues.push(id + (r.units === undefined ? ' · Original units missing on the 835.' : ' · Submitted and original units differ.'));
      focus.add('SV1:4'); focus.add('SV2:5'); focus.add('SVC:7');
    }
    if (line.date !== r.date) {
      issues.push(id + ' · Check the service date.');
      focus.add('DTP:3'); focus.add('DTM:2');
    }
    if (line.code !== r.code || line.revenue !== r.revenue) {
      issues.push(id + ' · Check the procedure and revenue code.');
      focus.add('SV1:1'); focus.add('SV2:2'); focus.add('SV2:1'); focus.add('SVC:1'); focus.add('SVC:4');
    }
    if (line.billed !== r.billed) issues.push(id + ' · Billed amounts differ.');
    const difference = r.billed - r.adjusted - r.costShare - r.paid;
    if (difference) issues.push(id + ' · Check the payment and adjustments.');
    const fields = [...r.fields.slice(2), ...line.fields, ...r.fields.slice(0, 2), ...line.serviceFields, ...r.serviceFields];
    const priority = (f: ExamplePosition) => Number(focus.has(f.tag + ':' + f.element));
    fields.sort((a,b) => priority(b) - priority(a));
    return { id, line, r, difference, fields };
  });
  const sum = (key: 'paid' | 'billed' | 'costShare') => rows.reduce((total, { r }) => total + r[key], 0);
  const submitted = rows.reduce((total, { line }) => total + line.billed, 0);
  const charges = { claim: source.billed, submitted, reported: result.billed, services: sum('billed'),
    fields: [source.charge, ...rows.map(row => row.line.fields[0]!), result.charge, ...rows.map(row => row.r.fields[0]!)] };
  if (source.billed !== result.billed || charges.services !== result.billed || submitted !== source.billed)
    issues.push('Check the claim charge against the line totals.');
  if (sum('costShare') !== result.costShare) issues.push('Patient responsibility differs from the line adjustments.');
  if (sum('paid') !== result.paid)
    issues.push('Check the reported payment against the claim and service lines.');
  return { issues, parties, evidence: { conflicts: result.conflicts, rows, charges, claim: source.ref, paid: result.paid, costShare: result.costShare } };
}

export function compareGeneratedPair(pair: { claim: string; remit: string }) {
  const source = read(pair.claim, true);
  const result = read(pair.remit, false);
  if (result.claims.length !== 1) throw Error('Expected a single remittance claim');
  const { issues, parties, evidence } = compareClaim(source.claims[0]!, result.claims[0]!);
  issues.unshift(...result.header.map(c => c.message));
  if (evidence && result.payment !== evidence.paid)
    issues.push('Check the reported payment against the claim total.');
  return { header: result.header, issues, parties, references: [source.claims[0]!.reference, result.claims[0]!.reference],
    payments: [result.paymentField!, result.claims[0]!.paidField!],
    evidence: evidence && { ...evidence, trace: result.trace, payment: result.payment! } };
}

// A match must be unique on both sides. Never break a tie by file order or charge.
export function compareGeneratedBatch(batch: { claims: string[]; remit: string }) {
  const sources = batch.claims.map((text, i) => read(text, true, i).claims[0]!);
  const { header, claims, payment, paymentField, trace } = read(batch.remit, false);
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
        : 'Missing from this 835. Check for a separate remittance.'], parties: null, evidence: null };
    return { ref, payer, references: [...left, ...right].map(c => c.reference), submitted: left.length, reported: right.length, ...comparison };
  });
  const total = claims.reduce((sum,c) => sum + c.paid, 0);
  if (!Number.isSafeInteger(total)) throw Error('Test total out of range');
  return { header, trace, payments: [paymentField!, ...claims.map(c => c.paidField!)], payment: payment!, total, rows, count: claims.length,
    balanced: !header.length && total === payment && rows.every(row => !row.issues.length) };
}
