import { fixture } from './fixture.js';
import type { CanonicalClaim } from '@rez-claims/contracts';
export function mixedExample(related = false) {
  const id = 'mixed';
  const [p, m, f] = (['professional', 'multi-line', 'facility'] as const).map((s) =>
    JSON.parse(fixture(id, s).toString()),
  );
  let envelope = [
    p.envelope.split('~')[0],
    'GS******9**FIXTURE',
    'ST*837*01*FIXTURE',
    'CLM*A*30000',
    'LX*1',
    'CLM*B*35000',
    'LX*1',
    'LX*2',
    'SE*7*01',
    'ST*837*02*FIXTURE',
    'CLM*C*60000',
    'LX*1',
    'SE*4*02',
    'GE*2*9',
    'IEA*1*000000001',
    '',
  ].join('~');
  const companions = [p, m, f].map(
    (
      {
        companion,
      }: { companion: Omit<CanonicalClaim, 'source' | 'claimReference' | 'billedCents'> },
      i,
    ) => {
      const claimSegment = [4, 6, 11][i]!;
      for (const line of companion.lines) line.sourceSegment = claimSegment + line.lineNo;
      return {
        claimSegment,
        group: '9',
        transaction: i === 2 ? '02' : '01',
        claimReference: 'ABC'[i]!,
        companion,
      };
    },
  );
  if (related) {
    envelope = envelope.replaceAll('000000001', '000000099');
    companions[1]!.companion.memberId = companions[0]!.companion.memberId;
  }
  return {
    bytes: Buffer.from(JSON.stringify({ envelope, companions })),
    companions,
    interchange: related ? '000000099' : '000000001',
  };
}
export function mixedFixture(related = false) {
  return mixedExample(related).bytes;
}
