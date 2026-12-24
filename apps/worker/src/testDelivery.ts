import { createHash } from 'node:crypto';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { prepareTestRemittance, inspectEnvelope, type TestRemittance } from '@rez-claims/x12';

type Profile = NonNullable<Parameters<typeof prepareTestRemittance>[1]>;
type Release = {
  route: 'local-test';
  timing: 'INITIATION' | 'SETTLEMENT';
  milestone: 'INITIATED' | 'SETTLED';
  role: 'finance';
  confirmed: true;
  employee: string;
  revision: string;
  digest: string;
};
const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

const syntheticId = (value: unknown) =>
  typeof value === 'string' && /^SYN-[A-Z0-9-]{1,32}$/.test(value);

function authorized(record: Record<string, unknown>) {
  return record.confirmed === true && record.role === 'finance' &&
    syntheticId(record.employee) && syntheticId(record.revision) &&
    (record.timing === 'INITIATION' || record.timing === 'SETTLEMENT') &&
    (record.milestone === 'SETTLED' ||
      (record.timing === 'INITIATION' && record.milestone === 'INITIATED'));
}

function validReceipt(receipt: Record<string, unknown>) {
  return authorized(receipt) && syntheticId(receipt.trace) &&
    typeof receipt.key === 'string' && /^test-[0-9]{9}\.835$/.test(receipt.key) &&
    typeof receipt.digest === 'string' && /^[a-f0-9]{64}$/.test(receipt.digest);
}

// Trusted rehearsal host only. Preserve one authorization per interchange before
// publishing. Repeated calls cannot silently change the reviewer or profile.
export async function publishTest835(
  files: LocalFolderExchangeAdapter,
  input: TestRemittance,
  profile: Profile,
  release?: Release,
) {
  const { bytes, batch, revision } = prepareTestRemittance(input, profile);
  release = structuredClone(release);
  const digest = hash(bytes);
  if (
    !(files instanceof LocalFolderExchangeAdapter) ||
    !release ||
    release.route !== 'local-test' ||
    !authorized(release) ||
    release.revision !== revision ||
    release.digest !== digest
  )
    throw Error('RELEASE_HELD');
  const control = batch.control;
  const key = 'test-' + control + '.835';
  const receipt = {
    key,
    digest,
    trace: batch.trace,
    revision: release.revision,
    timing: release.timing,
    milestone: release.milestone,
    employee: release.employee,
    role: release.role,
    confirmed: release.confirmed,
  };
  const proof = Buffer.from(JSON.stringify(receipt));
  await files.assertTraceAvailable(receipt.trace, control, (original, savedControl, savedTrace, prior) => {
    if (!validReceipt(prior)) return false;
    const { segments } = inspectEnvelope(original, { usage: 'T', versions: ['005010X221A1'] });
    const traces = segments.filter(row => row[0] === 'TRN');
    return segments[0]?.[13] === savedControl &&
      segments.filter(row => row[0] === 'ST').length === 1 &&
      segments.some(row => row[0] === 'ST' && row[1] === '835') &&
      traces.length === 1 && traces[0]?.[1] === '1' && traces[0][2] === savedTrace;
  });
  await files.archive(digest + '.bin', bytes);
  // Bind the payment trace across interchanges. Exclusive creation serializes
  // competing controls even when both preflight reads see an empty archive.
  const firstTrace = await files.claimPublication(
    'trace-' + hash(Buffer.from(receipt.trace)) + '.json',
    proof,
  );
  if (!firstTrace || !(await files.claimPublication('approval-' + control + '.json', proof))) {
    await files.verifyApproval(control, proof);
    if ((await files.outboundDigest(key)) !== digest) throw Error('VERIFY_PUBLICATION');
    return receipt;
  }
  const result = await files.publishOutbound(key, bytes);
  if (result.sha256 !== digest || result.size !== bytes.length || result.key !== key)
    throw Error('VERIFY_PUBLICATION');
  return receipt;
}

type Evidence = { key: string; digest: string; trace: string; at: number };
// Project independently recorded events. No response can establish Epic posting.
export function testDeliveryStatus(
  receipt: Awaited<ReturnType<typeof publishTest835>>,
  sent: number,
  due: number,
  now: number,
  pickup?: Evidence,
  reply?: Evidence & { response: string },
) {
  if (![sent, due, now].every((t) => Number.isSafeInteger(t) && t >= 0) || due < sent || now < sent)
    throw Error('INVALID_DELIVERY_CLOCK');
  const matches = (e: Evidence) =>
    e.key === receipt.key &&
    e.digest === receipt.digest &&
    e.trace === receipt.trace &&
    Number.isSafeInteger(e.at) &&
    sent <= e.at &&
    e.at <= now;
  // Only a correlated, recognized response can stop the clock.
  const late = now > due;
  if (
    !validReceipt(receipt) ||
    (pickup && !matches(pickup)) ||
    (reply && (!matches(reply) || !pickup || reply.at < pickup.at))
  )
    return { status: 'Verify exchange evidence', late };
  if (!pickup) return { status: 'Awaiting pickup', late };
  if (!reply) return { status: 'Awaiting acknowledgment', late };
  if (reply.response === '999_ACCEPTED') return { status: 'Acknowledged', late: reply.at > due };
  if (['TA1_REJECTED', '999_REJECTED'].includes(reply.response))
    return { status: 'Rejected', late: reply.at > due };
  return { status: 'Verify exchange evidence', late };
}
