import { createHash } from 'node:crypto';
import { parseCanonicalClaim } from '@rez-claims/contracts';
import { inspectFixture837, inspectFixtureBatch } from '@rez-claims/x12';
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function readFixture(bytes: Buffer) {
  let payload;
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw Error('INVALID_FIXTURE_PAYLOAD');
  }
  if (typeof payload?.envelope !== 'string') throw Error('INVALID_FIXTURE_PAYLOAD');
  return payload;
}
export function decode(bytes: Buffer, receiptId: string, raw = bytes) {
  const payload = readFixture(bytes);
  const envelope = Buffer.from(payload.envelope);
  // Local JSON archives include the companion. Exchange archives hold only the envelope.
  if (!raw.equals(bytes) && !raw.equals(envelope)) throw Error('FIXTURE_ARCHIVE_MISMATCH');
  let parsed;
  try {
    parsed = inspectFixture837(envelope);
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_ISA') return null;
    throw error;
  }
  return bindClaim(parsed, payload.companion, receiptId, digest(raw));
}
function bindClaim(
  parsed: ReturnType<typeof inspectFixture837>,
  companion: unknown,
  receiptId: string,
  sha256: string,
) {
  if (!companion || typeof companion !== 'object') throw Error('INVALID_FIXTURE_COMPANION');
  const claim = parseCanonicalClaim({
    ...companion,
    claimReference: parsed.claimReference,
    billedCents: parsed.billedCents,
    source: { ...parsed.source, receiptId, sha256 },
  });
  if (
    claim.lines.length !== parsed.lines.length ||
    claim.lines.some(
      (line, index) =>
        line.lineNo !== parsed.lines[index]!.lineNo ||
        line.sourceSegment !== parsed.lines[index]!.sourceSegment,
    ) ||
    claim.lines.reduce((sum, line) => sum + line.billedCents, 0) !== claim.billedCents
  )
    throw Error('FIXTURE_LINE_MISMATCH');
  return claim;
}
// Read-only. The entire generated JSON file, including companion evidence, is archived.
// Bind by absolute segment and controls so companion array order never assigns a person.
export function decodeSyntheticBatch(
  bytes: Buffer,
  receipt: { receiptId: string; sha256: string },
) {
  const { receiptId, sha256 } = receipt;
  if (digest(bytes) !== sha256) throw Error('FIXTURE_ARCHIVE_MISMATCH');
  const { envelope, companions } = readFixture(bytes);
  const parsed = inspectFixtureBatch(Buffer.from(envelope));
  if (!Array.isArray(companions) || companions.length !== parsed.length)
    throw Error('INVALID_FIXTURE_COMPANION');
  const bySegment = new Map(companions.map((c) => [c?.claimSegment, c]));
  return parsed.map((row) => {
    const entry = bySegment.get(row.source.claimSegment);
    if (
      !entry ||
      entry.group !== row.source.group ||
      entry.transaction !== row.source.transaction ||
      entry.claimReference !== row.claimReference
    )
      throw Error('INVALID_FIXTURE_COMPANION');
    return bindClaim(row, entry.companion, receiptId, sha256);
  });
}
