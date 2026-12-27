import { supportedBatch } from './remittanceScope.js';
import { inspectEnvelope } from './envelope.js';
import type { TestRemittance } from './testRemittance.js';

// Compare emitted fields with a previously approved synthetic allocation.
// This check does not grant authority, interpret partner files or infer liability.
export function checkTest835Output(bytes: Uint8Array, approved: Omit<TestRemittance, 'claims'> & {
  claims: readonly TestRemittance['claims'][number][];
}) {
  const { segments, transactions, groups, component } = inspectEnvelope(bytes, {
    usage: 'T', versions: ['005010X221A1'],
  });
  const fail = (): never => { throw Error('OUTPUT_MISMATCH'); };
  if (!supportedBatch(approved)) fail();
  if (transactions !== 1 || groups !== 1 || segments[0]?.[13] !== approved.control ||
      segments[1]?.[1] !== 'HP' || segments[1]?.[6] !== '1') fail();
  // One-based segment numbers include ISA and GS, matching the file analyzer.
  const locations: {
    trace: number; claim: number; service: number; date: number;
    co45: number | null; pr3: number | null; line: number;
  }[] = [];
  let cursor = 2;
  // Decode monetary fields as integer cents independently of the formatter.
  function expect(...fields: (string | number)[]) {
    const row = segments[cursor++];
    if (!row || row.length !== fields.length) return fail();
    for (const [index, value] of fields.entries()) {
      const actual = row[index]!;
      if (typeof value === 'number') {
        if (!/^(0|[1-9]\d{0,8})\.\d{2}$/.test(actual) ||
            BigInt(actual.replace('.', '')) !== BigInt(value)) fail();
      } else if (actual !== value) fail();
    }
    return cursor;
  }
  expect('ST', '835', '0001');
  expect('BPR', 'I', approved.amount, 'C', 'NON');
  const trace = expect('TRN', '1', approved.trace);
  expect('N1', 'PR', 'SAMPLE PLAN');
  expect('REF', '2U', 'SYN-PLAN');
  expect('N1', 'PE', 'SAMPLE PROVIDER', 'XX', approved.payee);
  // Equality with the archived allocation alone cannot establish balance.
  // Reconcile the paid-only profile after each monetary field matches its bytes.
  const cents = (n: number) => Number.isSafeInteger(n) && n >= 0 ? BigInt(n) : fail();
  const references = new Set<string>();
  const controls = new Set<string>();
  let total = 0n;
  for (const claim of approved.claims) {
    if (references.has(claim.reference) || controls.has(claim.control)) fail();
    references.add(claim.reference);
    controls.add(claim.control);
    const services = new Set<string>();
    let billed = 0n, paid = 0n, liability = 0n;
    const claimSegment = expect('CLP', claim.reference, '1', claim.billed, claim.paid, claim.responsibility, '', claim.control);
    for (const line of claim.lines) {
      if (services.has(line.reference)) fail();
      services.add(line.reference);
      const code = ['HC', line.procedure, ...(line.modifiers ?? [])].join(component);
      const units = String(line.units);
      const service = expect('SVC', code, line.billed, line.paid, line.revenue ?? '', units, '', units);
      const date = expect('DTM', '472', line.date.split('-').join(''));
      const co45 = line.contractual ? expect('CAS', 'CO', '45', line.contractual) : null;
      const pr3 = line.responsibility ? expect('CAS', 'PR', '3', line.responsibility) : null;
      const reference = expect('REF', '6R', line.reference);
      if (!line.paid || cents(line.billed) !== cents(line.paid) + cents(line.contractual) + cents(line.responsibility)) fail();
      billed += cents(line.billed);
      paid += cents(line.paid);
      liability += cents(line.responsibility);
      locations.push({ trace, claim: claimSegment, service, date, co45, pr3, line: reference });
    }
    if (paid === 0n || billed !== cents(claim.billed) || paid !== cents(claim.paid) ||
        liability !== cents(claim.responsibility)) fail();
    total += paid;
  }
  if (total === 0n || total !== cents(approved.amount)) fail();
  // Envelope inspection already verified the trailer counts and control pairs.
  if (segments[cursor]?.[0] !== 'SE') fail();
  return locations;
}
