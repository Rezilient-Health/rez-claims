import { isDeepStrictEqual } from 'node:util';
import { inspectEnvelope } from '@rez-claims/x12';

// Only the provisioned, informational correction profile can be quarantined.
// A matching digest alone does not prove the sender, destination or purpose.
export function testCorrectionEnvelope(document: string) {
  const { segments, repetition, component } = inspectEnvelope(Buffer.from(document), {
    usage: 'T',
    versions: ['005010X221A1'],
  });
  const [isa, group, transaction, payment] = segments;
  if (
    segments.map((row) => row[0]).join('/') !== 'ISA/GS/ST/BPR/TRN/N1/CLP/SE/GE/IEA' ||
    isa?.[1] !== '00' ||
    isa[2]?.trim() ||
    isa[3] !== '00' ||
    isa[4]?.trim() ||
    isa[5] !== 'ZZ' ||
    isa[6]?.trim() !== 'SYN-REZ' ||
    isa[7] !== 'ZZ' ||
    isa[8]?.trim() !== 'SYN-PARTNER' ||
    isa[12] !== '00501' ||
    !/^\d{9}$/.test(isa[13] ?? '') ||
    group?.[1] !== 'HP' ||
    group[2] !== 'SYN-CLAIMS' ||
    group[3] !== 'SYN-INBOX' ||
    group[7] !== 'X' ||
    transaction?.[1] !== '835' ||
    !isDeepStrictEqual(payment, ['BPR', 'I', '0', 'C', 'NON']) ||
    // This test profile has scalar fields only. Preserve ISA element boundaries.
    segments.slice(3, 7).some((row) =>
      row.some((field) => field.includes(repetition) || field.includes(component)),
    )
  )
    throw Error('UNMATCHED_DOCUMENT');
  return segments;
}
