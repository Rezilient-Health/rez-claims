import { createHash } from 'node:crypto';

// Deterministic, synthetic route exercises. No caller inputs or patient fields.
function example(control: string, reference: string) {
  const isa = [
    'ISA', '00', ' '.repeat(10), '00', ' '.repeat(10), 'ZZ', 'SYN'.padEnd(15),
    'ZZ', 'TEST'.padEnd(15), '261216', '1200', '^', '00501', control, '0', 'T', ':',
  ].join('*');
  return Buffer.from([
    isa, 'GS*FIX*FROM*TO***9**PRO', 'ST*837*01*PRO', 'CLM*FIRST', 'SE*3*01', 'GE*1*9',
    'GS*FIX*FROM*TO***10**FAC', 'ST*837*01*FAC', 'CLM*' + reference, 'SE*3*01', 'GE*1*10',
    'IEA*2*' + control, '',
  ].join('~'));
}

export function controlExamples() {
  return [
    { key: 'rez-test-01-original.837', bytes: example('000800001', 'SECOND') },
    { key: 'rez-test-02-repeat.837', bytes: example('000800001', 'SECOND') },
    { key: 'rez-test-03-conflict.837', bytes: example('000800001', 'CHANGE') },
    { key: 'rez-test-04-distinct.837', bytes: example('000800002', 'FOURTH') },
  ];
}

const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
export const controlManifest = controlExamples().map(({ key, bytes }) => ({
  source_hash: hash(key), sha256: hash(bytes), size: BigInt(bytes.length),
}));
