import { fixture } from './fixture.js';
import { parseCanonicalClaim, type CanonicalClaim } from '@rez-claims/contracts';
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

// An original synthetic household. The dependent and subscriber share coverage
// but have distinct verified individual tokens, independent of their names.
export function familyExample() {
  const subscriber = {
    name: 'Avery Example',
    birthDate: '1986-03-14',
    sex: 'Female',
    address: '100 Example Lane, Sample City, NC 00000',
  } as const;
  const child = {
    ...subscriber,
    name: 'Riley Example',
    birthDate: '2016-09-08',
    sex: 'Male',
  } as const;
  const interchange = '000000201';
  const envelope = [
    JSON.parse(fixture('family', 'professional').toString())
      .envelope.split('~')[0]
      .replace('000000001', interchange),
    'GS******9**FIXTURE',
    'ST*837*01*FIXTURE',
    'CLM*A*30000',
    'LX*1',
    'CLM*B*30000',
    'LX*1',
    'SE*6*01',
    'ST*837*02*FIXTURE',
    'CLM*A*30000',
    'LX*1',
    'CLM*D*30000',
    'LX*1',
    'CLM*E*30000',
    'LX*1',
    'SE*8*02',
    'ST*837*03*FIXTURE',
    'CLM*C*60000',
    'LX*1',
    'SE*4*03',
    'GE*3*9',
    'IEA*1*' + interchange,
    '',
  ].join('~');
  const companions = ['A', 'B', 'A', 'D', 'E', 'C'].map((claimReference, i) => {
    const claimSegment = [4, 6, 10, 12, 14, 18][i]!;
    const self = claimReference === 'C';
    const companion: Omit<CanonicalClaim, 'source' | 'claimReference' | 'billedCents'> = JSON.parse(
      fixture('family', self ? 'facility' : 'professional').toString(),
    ).companion;
    companion.memberId = self ? 'SYN-M90001' : 'SYN-M90002';
    companion.lines[0]!.sourceSegment = claimSegment + 1;
    if (claimReference === 'D') companion.billingNpi = '0000000000';
    if (claimReference === 'E') companion.lines[0]!.serviceDate = '2026-04-17';
    companion.syntheticParties = {
      patient: self ? subscriber : child,
      subscriber,
      relationship: self ? 'Self' : 'Child',
      subscriberId: 'SYN-SUB-901',
      groupNumber: 'SYN-GROUP-41',
      payer: 'Example Health Plan',
    };
    return {
      claimSegment,
      group: '9',
      transaction: i < 2 ? '01' : self ? '03' : '02',
      claimReference,
      companion,
    };
  });
  return { bytes: Buffer.from(JSON.stringify({ envelope, companions })), companions, interchange };
}

// Build the exact expected encounters from a recognized synthetic archive.
export function exampleClaims(example: ReturnType<typeof mixedExample> | ReturnType<typeof familyExample>,
  receiptId: string, sha256: string) {
  return example.companions.map((entry) =>
    parseCanonicalClaim({
      ...entry.companion,
      claimReference: entry.claimReference,
      billedCents: entry.companion.lines.reduce((sum, line) => sum + line.billedCents, 0),
      source: {
        receiptId,
        sha256,
        group: entry.group,
        interchange: example.interchange,
        transaction: entry.transaction,
        claimSegment: entry.claimSegment,
        version: 'FIXTURE',
      },
    }),
  );
}
