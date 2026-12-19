import { controlCases, controlExamplesById } from '@rez-claims/contracts';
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
  const keys = {
    initial: 'rez-test-01-original.837',
    repeat: 'rez-test-02-repeat.837',
    changed: 'rez-test-03-conflict.837',
    distinct: 'rez-test-04-distinct.837',
  };
  return controlCases.map((id) => {
    const { control, facility } = controlExamplesById[id];
    return { id, key: keys[id], bytes: example(control, facility) };
  });
}

const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
export const controlManifest = controlExamples().map(({ key, bytes }) => ({
  source_hash: hash(key), sha256: hash(bytes), size: BigInt(bytes.length),
}));

export function matchedExample(row: typeof controlManifest[number]) {
  const index = controlManifest.findIndex((sample) =>
    sample.source_hash === row.source_hash && sample.sha256 === row.sha256 && sample.size === row.size);
  return index < 0 ? {} : { controlExample: controlCases[index]! };
}

type Party = { qualifier: string; interchangeId: string };
export function controlScope(
  profile: { direction: string; usage: string; sender: Party; receiver: Party },
  interchange: string,
) {
  const scope = JSON.stringify([
    profile.direction, profile.usage,
    profile.sender.qualifier, profile.sender.interchangeId,
    profile.receiver.qualifier, profile.receiver.interchangeId,
    interchange,
  ]);
  return createHash('sha256').update(scope).digest('hex');
}
