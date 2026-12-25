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

const exact = (value: object, fields: string[]) =>
  Object.keys(value).length === fields.length && fields.every(k => Object.hasOwn(value, k));
const approvalFields = ['digest', 'timing', 'milestone', 'employee', 'role', 'revision', 'confirmed'];

function authorized(record: Record<string, unknown>) {
  return record.confirmed === true && record.role === 'finance' &&
    syntheticId(record.employee) && syntheticId(record.revision) &&
    (record.timing === 'INITIATION' || record.timing === 'SETTLEMENT') &&
    (record.milestone === 'SETTLED' ||
      (record.timing === 'INITIATION' && record.milestone === 'INITIATED'));
}

function validReceipt(receipt: Record<string, unknown>) {
  return exact(receipt, [...approvalFields, 'key', 'trace']) && authorized(receipt) && syntheticId(receipt.trace) &&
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
    !exact(release, [...approvalFields, 'route']) ||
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
  const matches = (e: Evidence, response = false) => {
    const extra = response ? ['at', 'response'] : ['at'];
    const fields = Object.keys(receipt) as (keyof typeof receipt)[];
    return (exact(e, ['key', 'digest', 'trace', ...extra]) ||
      (exact(e, [...fields, ...extra]) && fields.every(k => Reflect.get(e, k) === receipt[k]))) &&
    e.key === receipt.key &&
    e.digest === receipt.digest &&
    e.trace === receipt.trace &&
    Number.isSafeInteger(e.at) &&
    sent <= e.at &&
    e.at <= now;
  };
  // Only a correlated, recognized response can stop the clock.
  const late = now > due;
  if (
    !validReceipt(receipt) ||
    (pickup && !matches(pickup)) ||
    (reply && (!matches(reply, true) || !pickup || reply.at < pickup.at))
  )
    return { status: 'Verify exchange evidence', late };
  if (!pickup) return { status: 'Awaiting pickup', late };
  if (!reply) return { status: 'Awaiting acknowledgment', late };
  if (reply.response === '999_ACCEPTED') return { status: 'Acknowledged', late: reply.at > due };
  if (['TA1_REJECTED', '999_REJECTED'].includes(reply.response))
    return { status: 'Rejected', late: reply.at > due };
  return { status: 'Verify exchange evidence', late };
}

type Clock = { sent: number; due: number };
type Reply = Evidence & { response: string };
type Receipt = Awaited<ReturnType<typeof publishTest835>>;

// Trusted local host supplies the release clock while the outbound file is present.
// Each immutable record binds the preceding bytes. Observation never republishes.
export async function trackTest835(
  files: LocalFolderExchangeAdapter,
  receipt: Receipt,
  now: number,
  change?: Clock | Evidence | Reply,
) {
  receipt = structuredClone(receipt);
  change = structuredClone(change);
  if (!(files instanceof LocalFolderExchangeAdapter) || !validReceipt(receipt))
    throw Error('VERIFY_DELIVERY');
  const control = receipt.key.slice(5, 14);
  const proof = Buffer.from(JSON.stringify(receipt));
  await files.verifyApproval(control, proof);
  const index = await files.readDeliveryRecord('trace-' + hash(Buffer.from(receipt.trace)) + '.json');
  const outbound = await files.outboundDigest(receipt.key);
  if (!index?.equals(proof) || !(await files.readVerifiedArchive(receipt.digest)) ||
      (outbound !== null && outbound !== receipt.digest)) throw Error('VERIFY_DELIVERY');

  const stage = !change ? undefined : 'sent' in change ? 'clock' : 'response' in change ? 'reply' : 'pickup';
  let previous = hash(proof);
  async function record<T extends Clock | Evidence | Reply>(
    name: string, fields: string[], validate: (event: T) => boolean,
  ): Promise<T | undefined> {
    const key = 'delivery-' + control + '-' + name + '.json';
    const stored = await files.readDeliveryRecord(key);
    if (!stored && stage !== name) return undefined;
    let event: T;
    try {
      event = stage === name ? change : JSON.parse(stored!.toString()).event;
    } catch {
      throw Error('VERIFY_DELIVERY');
    }
    if (!event || !exact(event, fields) || !validate(event)) throw Error('VERIFY_DELIVERY');
    const ordered = Object.fromEntries(fields.map(key => [key, Reflect.get(event, key)]));
    const bytes = Buffer.from(JSON.stringify({ previous, event: ordered }));
    if (stored && !stored.equals(bytes))
      throw Error(stage === name ? 'OBJECT_CONTENT_CONFLICT' : 'VERIFY_DELIVERY');
    if (!stored) {
      // A partial restore needs investigation before recreating a predecessor.
      if (name === 'clock' && (!outbound || await files.readDeliveryRecord('delivery-' + control + '-pickup.json')))
        throw Error('VERIFY_DELIVERY');
      if (name !== 'reply' && await files.readDeliveryRecord('delivery-' + control + '-reply.json'))
        throw Error('VERIFY_DELIVERY');
      await files.claimPublication(key, bytes);
    }
    previous = hash(bytes);
    return event;
  }
  const clock = await record<Clock>('clock', ['sent', 'due'], ({ sent, due }) =>
    testDeliveryStatus(receipt, sent, due, now).status === 'Awaiting pickup');
  if (!clock) throw Error('VERIFY_DELIVERY_CLOCK');
  const status = (pickup?: Evidence, reply?: Reply) =>
    testDeliveryStatus(receipt, clock.sent, clock.due, now, pickup, reply);
  const fields = ['key', 'digest', 'trace', 'at'];
  const pickup = await record<Evidence>('pickup', fields, e => status(e).status === 'Awaiting acknowledgment');
  const reply = await record<Reply>('reply', [...fields, 'response'], e =>
    ['Acknowledged', 'Rejected'].includes(status(pickup, e).status));
  return { ...status(pickup, reply), clock, pickup, reply };
}
