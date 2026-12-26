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
  for (const claim of approved.claims) {
    const claimSegment = expect('CLP', claim.reference, '1', claim.billed, claim.paid, claim.responsibility, '', claim.control);
    for (const line of claim.lines) {
      const code = ['HC', line.procedure, ...(line.modifiers ?? [])].join(component);
      const units = String(line.units);
      const service = expect('SVC', code, line.billed, line.paid, line.revenue ?? '', units, '', units);
      const date = expect('DTM', '472', line.date.split('-').join(''));
      const co45 = line.contractual ? expect('CAS', 'CO', '45', line.contractual) : null;
      const pr3 = line.responsibility ? expect('CAS', 'PR', '3', line.responsibility) : null;
      const reference = expect('REF', '6R', line.reference);
      locations.push({ trace, claim: claimSegment, service, date, co45, pr3, line: reference });
    }
  }
  // Envelope inspection already verified the trailer counts and control pairs.
  if (segments[cursor]?.[0] !== 'SE') fail();
  return locations;
}
