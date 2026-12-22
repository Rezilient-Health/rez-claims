import { parseSyntheticObject } from '@rez-claims/domain';
import { createHash } from 'node:crypto';
import { fixture } from '@rez-claims/db';
import { parseCanonicalClaim, scenarios, type Scenario } from '@rez-claims/contracts';
import { inspectFixture837, inspectFixtureBatch } from '@rez-claims/x12';
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function readFixture(bytes: Buffer) {
  let payload;
  try {
    payload = parseSyntheticObject(bytes);
  } catch {
    throw Error('INVALID_FIXTURE_PAYLOAD');
  }
  if (typeof payload?.envelope !== 'string') throw Error('INVALID_FIXTURE_PAYLOAD');
  if (
    Object.keys(payload).length !== 2 ||
    !(Object.hasOwn(payload, 'companion') || Object.hasOwn(payload, 'companions'))
  )
    throw Error('INVALID_FIXTURE_PAYLOAD');
  return { envelope: payload.envelope, companion: payload.companion, companions: payload.companions };
}
export function decode(
  bytes: Buffer,
  receiptId: string,
  raw = bytes,
  exchange?: { batch: string; scenario: Scenario },
) {
  const payload = readFixture(bytes);
  const envelope = Buffer.from(payload.envelope);
  // A raw 837 does not authenticate the synthetic patient or service details.
  // Bind both inputs to the worker's expected batch and scenario before mapping.
  if (exchange) {
    if (!raw.equals(envelope)) throw Error('FIXTURE_ARCHIVE_MISMATCH');
    if (
      !scenarios.includes(exchange.scenario) ||
      !bytes.equals(Buffer.from(fixture(exchange.batch, exchange.scenario)))
    )
      throw Error('FIXTURE_SOURCE_MISMATCH');
  } else if (!raw.equals(bytes)) {
    throw Error('FIXTURE_ARCHIVE_MISMATCH');
  }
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
  if (
    !companion ||
    typeof companion !== 'object' ||
    ['source', 'claimReference', 'billedCents'].some((key) => Object.hasOwn(companion, key))
  )
    throw Error('INVALID_FIXTURE_COMPANION');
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
      Object.keys(entry).length !== 5 ||
      entry.group !== row.source.group ||
      entry.transaction !== row.source.transaction ||
      entry.claimReference !== row.claimReference
    )
      throw Error('INVALID_FIXTURE_COMPANION');
    return bindClaim(row, entry.companion, receiptId, sha256);
  });
}
