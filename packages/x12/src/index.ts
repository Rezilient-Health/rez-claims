import { inspectEnvelope } from './envelope.js';
export { inspectEnvelope, tokenize } from './envelope.js';
export { indexClaimArchive, type ClaimRoute } from './claimRoute.js';

export function compareDelivery(
  previous: { sha256: string; control: string },
  incoming: { sha256: string; control: string },
) {
  if (previous.sha256 === incoming.sha256) return 'REPEATED_BYTES';
  return previous.control === incoming.control ? 'REUSED_CONTROL' : 'DISTINCT';
}

// Only for the generated FIXTURE dialect. Its CLM amount is already in cents.
export function inspectFixtureBatch(bytes: Uint8Array) {
  const { segments, component, repetition } = inspectEnvelope(bytes, {
    usage: 'T',
    versions: ['FIXTURE'],
  });
  // Generated examples have fixed partners and a frozen interchange clock.
  // Delimiters come from tokenization and ISA15 was checked by inspectEnvelope.
  const isa = segments[0]!;
  const fixed = [
    '00', ' '.repeat(10), '00', ' '.repeat(10),
    'ZZ', 'SYN'.padEnd(15), 'ZZ', 'TEST'.padEnd(15), '261216', '1200',
  ];
  if (
    fixed.some((field, i) => isa[i + 1] !== field) ||
    isa[12] !== '00501' ||
    !/^\d{9}$/.test(isa[13]!) ||
    isa[14] !== '0'
  )
    throw Error('UNSUPPORTED_FIXTURE_837');
  // The generated dialect carries only one GS control and the version.
  // Reject additional evidence instead of silently dropping it when binding claims.
  for (const fields of segments) {
    if (fields[0] === 'GS') {
      if (fields.length !== 9 || fields.slice(1, 6).some(Boolean) || !/^\d+$/.test(fields[6]!) || fields[7])
        throw Error('UNSUPPORTED_FIXTURE_837');
    } else if (['SE', 'GE', 'IEA'].includes(fields[0]!) && fields.length !== 3)
      throw Error('UNSUPPORTED_FIXTURE_837');
  }
  const interchange = isa[13]!;
  const claims = [];
  const jobs = new Set<string>();
  const groups = new Set<string>();
  let cursor = 1;
  // Envelope inspection already checked every enclosing pair and count.
  while (segments[cursor]![0] === 'GS') {
    const group = segments[cursor++]![6]!;
    if (groups.has(group)) throw Error('AMBIGUOUS_FIXTURE_GROUP');
    groups.add(group);
    const controls = new Set<string>();
    while (segments[cursor]![0] === 'ST') {
      const st = segments[cursor++]!;
      const transaction = st[2]!;
      if (
        st[1] !== '837' ||
        !/^\d+$/.test(transaction) ||
        st[3] !== 'FIXTURE' ||
        st.length !== 4 ||
        segments[cursor]![0] !== 'CLM'
      )
        throw Error('UNSUPPORTED_FIXTURE_837');
      if (controls.has(transaction)) throw Error('AMBIGUOUS_FIXTURE_TRANSACTION');
      controls.add(transaction);
      while (segments[cursor]![0] === 'CLM') {
        const claimSegment = cursor + 1;
        const clm = segments[cursor++]!;
        const claimReference = clm[1];
        if (
          clm.length !== 3 ||
          !claimReference?.trim() ||
          claimReference.includes(component) ||
          claimReference.includes(repetition) ||
          !/^(0|[1-9]\d*)$/.test(clm[2]!) ||
          !Number.isSafeInteger(Number(clm[2]))
        )
          throw Error('UNSUPPORTED_FIXTURE_837');
        // I8 keys jobs by receipt + ST02 + CLM01, even across different groups.
        const key = JSON.stringify([transaction, claimReference]);
        if (jobs.has(key)) throw Error('AMBIGUOUS_FIXTURE_JOB');
        jobs.add(key);
        const lines = [];
        while (segments[cursor]![0] === 'LX') {
          const row = segments[cursor++]!;
          const lineNo: number = lines.length + 1;
          if (row.length !== 2 || row[1] !== String(lineNo)) throw Error('INVALID_FIXTURE_LINE');
          lines.push({ lineNo, sourceSegment: cursor });
        }
        if (!lines.length) throw Error('INVALID_FIXTURE_LINE');
        claims.push({
          source: { interchange, group, transaction, version: st[3], claimSegment },
          claimReference,
          billedCents: Number(clm[2]),
          lines,
        });
      }
      if (segments[cursor++]![0] !== 'SE') throw Error('UNSUPPORTED_FIXTURE_837');
    }
    cursor++; // GE
  }
  return claims;
}

// Existing posting paths accept just one claim and must never truncate a batch.
export function inspectFixture837(bytes: Uint8Array) {
  const claims = inspectFixtureBatch(bytes);
  if (claims.length !== 1) throw Error('UNSUPPORTED_FIXTURE_837');
  return claims[0]!;
}
export { inspectTestSubmissions, type Submission } from './submission.js';
export { buildTestRemittance, prepareTestRemittance, type TestRemittance } from './testRemittance.js';

export { compareRemittanceGrouping } from './remittanceGrouping.js';
export * from './intakeResponse.js';
export { verifyTestReply } from './intakeReadback.js';
