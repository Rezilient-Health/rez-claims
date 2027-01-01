import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { buildTestRemittance, inspectEnvelope } from '@rez-claims/x12';
import { exampleRemittance } from '@rez-claims/x12/examples';
import { mixed837, reviewIntake } from './linked-intake.mjs';
import { collect835 } from './partner-835.mjs';
import { testClient, versionedTestFiles } from './synthetic-exchange.mjs';

// This test profile echoes the interchange control in the reply. Production
// correlation, acknowledgment requirements and deadlines await partner sign-off.
export function match999(bytes, control) {
  const { segments: rows } = inspectEnvelope(bytes, { usage: 'T', versions: ['005010X231A1'] });
  const [isa, gs, st, group, transaction, result, summary] = rows;
  if (
    rows.length !== 10 ||
    isa[6].trim() !== 'SYN-PARTNER' ||
    isa[8].trim() !== 'SYN-REZ' ||
    isa[13] !== control ||
    gs[1] !== 'FA' ||
    gs[2] !== 'SYN-INBOX' ||
    gs[3] !== 'SYN-CLAIMS' ||
    st[1] !== '999' ||
    st[3] !== gs[8] ||
    group.join('*') !== 'AK1*HP*1*005010X221A1' ||
    transaction.join('*') !== 'AK2*835*0001'
  )
    throw Error('UNMATCHED_999');
  if (result.join('*') === 'IK5*A' && summary.join('*') === 'AK9*A*1*1*1') return 'ACCEPTED';
  if (result.join('*') === 'IK5*R' && summary.join('*') === 'AK9*R*1*1*0') return 'REJECTED';
  throw Error('INCONSISTENT_999');
}

function intakeKeys(id) {
  return [
    'exchange/inbound/' + id + '.837',
    'archive/raw/' + id + '.837',
    ...['TA1', '999', '277CA'].map((kind) => 'exchange/outbound/' + id + '.' + kind),
  ];
}

export async function exercise835(client, scope, form, partner = collect835, release) {
  if (!['837I', '837P'].includes(form)) throw Error('TEST_FORM_REQUIRED');
  const id = randomUUID();
  const { batch, profile } = exampleRemittance(form);
  const control = String(randomInt(1, 1000000000)).padStart(9, '0');
  batch.control = profile.payment.control = control;

  const { created, put, read } = versionedTestFiles(client, scope);
  const root = 'rez-claims-demo/';
  const archive = root + 'archive/raw/' + id + '.835';
  const output = root + 'exchange/outbound/' + id + '.835';
  const response = root + 'exchange/inbound/' + id + '.999';
  let intake;
  if (release) {
    const { timing, milestone } = release;
    const keys = intakeKeys(id).map((key) => root + key);
    // Reserve four distinct controls immediately before the 835, wrapping at one.
    const original = String(((Number(control) - 1 - 4 + 999999999) % 999999999) + 1).padStart(9, '0');
    await put(keys[0], mixed837(form, original));
    await put(keys[1], await read(keys[0]));
    const { digest: sha256, size } = created.get(keys[0]);
    const { decisions, replies } = reviewIntake(
      await read(keys[1]),
      { sha256, size },
      form,
      batch,
      timing,
      milestone,
    );
    for (const [index, reply] of replies.entries()) {
      const key = keys[index + 2];
      await put(key, reply.bytes);
      reply.check(await read(key));
    }
    intake = { timing, milestone, original, decisions };
    if (!decisions.some((row) => row.status === 'DUE')) return save('NOT_DUE', false);
  }
  const bytes = Buffer.from(buildTestRemittance(batch, profile));
  await put(archive, bytes);
  await put(output, await read(archive));
  let pickedUp = false;
  await partner(
    {
      pickup: async () => {
        const file = await read(output);
        pickedUp = true;
        return file;
      },
      reply: async (ack) => {
        if (!pickedUp || !Buffer.isBuffer(ack) || !ack.length || ack.length > 65536)
          throw Error('INVALID_REPLY');
        await put(response, ack);
      },
    },
    form,
  );
  const status = !pickedUp
    ? 'AWAITING_PICKUP'
    : !created.has(response)
      ? 'AWAITING_999'
      : match999(await read(response), control);
  return save(status, pickedUp);

  async function save(status, pickedUp) {
    const due = status !== 'NOT_DUE';
    const report = {
      id,
      form,
      control,
      intake,
      pickedUp,
      status,
      trace: due ? batch.trace : null,
      cents: due ? batch.amount : 0,
      claims: (due ? batch.claims : []).map((c) => ({
        reference: c.reference,
        cents: c.paid,
        services: c.lines.length,
      })),
      evidence: [...created].map(([key, ref]) => ({ key, version: ref.VersionId, sha256: ref.digest })),
    };
    const manifest = root + 'processing/' + id + '/835.json';
    await put(manifest, Buffer.from(JSON.stringify(report)));
    await read(manifest);
    return {
      id,
      form,
      status,
      pickedUp,
      manifest,
      cents: report.cents,
      digest: created.get(manifest).digest,
    };
  }
}

// Start with a digest retained outside S3. Never use object paths from a manifest.
export async function verify835(client, scope, id, digest) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) || !/^[a-f0-9]{64}$/.test(digest))
    throw Error('INVALID_TEST_REFERENCE');
  async function get(suffix, sha, version) {
    const obj = await client.send(
      new GetObjectCommand({
        ...scope,
        Key: 'rez-claims-demo/' + suffix,
        VersionId: version,
      }),
    );
    if (
      !obj.VersionId ||
      obj.VersionId === 'null' ||
      (version && obj.VersionId !== version) ||
      !Number.isSafeInteger(obj.ContentLength) ||
      obj.ContentLength < 1 ||
      obj.ContentLength > 65536
    ) {
      obj.Body?.destroy?.();
      throw Error('VERSION_MISMATCH');
    }
    const bytes = Buffer.from(await obj.Body.transformToByteArray());
    if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('CHECKSUM_MISMATCH');
    return bytes;
  }
  const report = JSON.parse(await get('processing/' + id + '/835.json', digest));
  const { form, control, evidence } = report;
  if (
    report.id !== id ||
    !['837P', '837I'].includes(form) ||
    !/^\d{9}$/.test(control) ||
    !Array.isArray(evidence)
  )
    throw Error('INCOMPLETE_EVIDENCE');
  let cursor = 0;
  async function load(suffix) {
    const { key, sha256, version } = evidence[cursor++] ?? {};
    if (!version || key !== 'rez-claims-demo/' + suffix) throw Error('INVALID_EVIDENCE');
    return get(suffix, sha256, version);
  }
  const { batch, profile } = exampleRemittance(form);
  batch.control = profile.payment.control = control;
  if (report.intake) {
    const keys = intakeKeys(id);
    const inbound = await load(keys[0]);
    const archived = await load(keys[1]);
    const { original, timing, milestone } = report.intake;
    if (!inbound.equals(archived) || !inbound.equals(mixed837(form, original)))
      throw Error('SOURCE_MISMATCH');
    const { decisions, replies } = reviewIntake(
      archived,
      { size: inbound.length, sha256: evidence[0].sha256 },
      form,
      batch,
      timing,
      milestone,
    );
    if (!isDeepStrictEqual(decisions, report.intake.decisions)) throw Error('DECISION_MISMATCH');
    for (const [i, reply] of replies.entries()) reply.check(await load(keys[i + 2]));
    const due = decisions.filter((row) => row.status === 'DUE');
    // Check the actual run prefix, including unexpected files omitted from the manifest.
    const Prefix = 'rez-claims-demo/exchange/outbound/' + id + '.';
    const listed = await client.send(new ListObjectsV2Command({ ...scope, Prefix, MaxKeys: 5 }));
    const expected = [...replies.map((r) => r.kind), ...(due.length ? ['835'] : [])].map(
      (k) => Prefix + k,
    );
    if (
      listed.IsTruncated ||
      !isDeepStrictEqual(listed.Contents?.map((row) => row.Key).sort(), expected.sort())
    )
      throw Error('OUTBOUND_INVENTORY_MISMATCH');
    if (!due.length) {
      if (
        cursor !== evidence.length ||
        report.status !== 'NOT_DUE' ||
        report.cents !== 0 ||
        report.trace !== null ||
        report.pickedUp !== false ||
        report.claims.length
      )
        throw Error('UNEXPECTED_RELEASE');
      return { id, form, claims: 0, cents: 0, status: 'NOT_DUE' };
    }
  }
  if (report.pickedUp !== true || evidence.length !== cursor + 3) throw Error('INCOMPLETE_EVIDENCE');
  const files = [
    await load('archive/raw/' + id + '.835'),
    await load('exchange/outbound/' + id + '.835'),
    await load('exchange/inbound/' + id + '.999'),
  ];
  if (
    !files[0].equals(files[1]) ||
    !files[1].equals(buildTestRemittance(batch, profile)) ||
    report.trace !== batch.trace ||
    report.cents !== batch.amount ||
    !isDeepStrictEqual(
      report.claims,
      batch.claims.map((c) => ({
        reference: c.reference,
        cents: c.paid,
        services: c.lines.length,
      })),
    ) ||
    report.status !== match999(files[2], control)
  )
    throw Error('EVIDENCE_MISMATCH');
  return { id, form, claims: report.claims.length, cents: report.cents, status: report.status };
}

if (import.meta.main) {
  let client;
  try {
    const verify = process.argv[2] === '--verify' && process.argv.length === 5;
    const linked = process.argv[2] === '--linked-test';
    if (!verify && (process.argv.length !== 3 || (!linked && process.argv[2] !== '--isolated-test')))
      throw Error('TEST_ONLY');
    const aws = testClient();
    client = aws.client;
    if (verify) {
      const result = await verify835(client, aws.scope, process.argv[3], process.argv[4]);
      console.log(JSON.stringify(result));
      if (!['ACCEPTED', 'NOT_DUE'].includes(result.status)) process.exitCode = 2;
    } else {
      const scenarios = linked
        ? [
            ['837P', { timing: 'INITIATION', milestone: 'INITIATED' }, 'ACCEPTED'],
            ['837I', { timing: 'SETTLEMENT', milestone: 'INITIATED' }, 'NOT_DUE'],
            ['837I', { timing: 'SETTLEMENT', milestone: 'SETTLED' }, 'ACCEPTED'],
          ]
        : [
            ['837P', undefined, 'ACCEPTED'],
            ['837I', undefined, 'ACCEPTED'],
          ];
      for (const [form, release, expected] of scenarios) {
        const result = await exercise835(client, aws.scope, form, collect835, release);
        console.log(JSON.stringify(result));
        if (result.status !== expected) throw Error('REVIEW_REQUIRED');
      }
    }
  } catch {
    console.error('Test exchange stopped. Inspect isolated test versions before another run.');
    process.exitCode = 1;
  } finally {
    client?.destroy();
  }
}
