import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { buildTestRemittance, inspectEnvelope } from '@rez-claims/x12';
import { exampleRemittance } from '@rez-claims/x12/examples';
import {
  mixed837,
  reviewIntake,
  reviewCorrection,
  senderControl,
  reviewSenderFile,
} from './linked-intake.mjs';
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
  const publishedAt = Date.now();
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
  if (!pickedUp) return save('AWAITING_PICKUP', false);
  if (!created.has(response)) return save('AWAITING_999', true);
  const bytes999 = await read(response);
  let status;
  try {
    status = match999(bytes999, control);
  } catch (error) {
    // Preserve the rejected input and the publication reference even when
    // the caller stops on the initial invalid acknowledgment.
    error.delivery = await save('REVIEW_REQUIRED', true);
    throw error;
  }
  return save(status, true);

  async function save(status, pickedUp) {
    const due = status !== 'NOT_DUE';
    const report = {
      id,
      form,
      control,
      intake,
      pickedUp,
      publishedAt: due ? publishedAt : undefined,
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
async function inspectDelivery(client, scope, id, digest) {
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
      return {
        get,
        intake: report.intake,
        control,
        summary: { id, form, claims: 0, cents: 0, status: 'NOT_DUE' },
      };
    }
  }
  const pending = ['AWAITING_PICKUP', 'AWAITING_999'].includes(report.status);
  if (
    report.pickedUp !== (report.status !== 'AWAITING_PICKUP') ||
    evidence.length !== cursor + (pending ? 2 : 3)
  )
    throw Error('INCOMPLETE_EVIDENCE');
  const files = [
    await load('archive/raw/' + id + '.835'),
    await load('exchange/outbound/' + id + '.835'),
    pending ? null : await load('exchange/inbound/' + id + '.999'),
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
    (!pending && report.status !== observe({}, files[2], control).status)
  )
    throw Error('EVIDENCE_MISMATCH');
  return {
    summary: {
      id,
      form,
      claims: report.claims.length,
      cents: report.cents,
      status: report.status,
    },
    intake: report.intake,
    linked: !!report.intake,
    publishedAt: report.publishedAt,
    control,
    outbound: files[1],
    firstReply: files[2],
    get,
  };
}

// The receipt is scoped to the rejected transaction in a verified mixed test file.
// Only one correction is allowed per rejection. Conditional writes prevent concurrent
// resubmissions. An interrupted set requires investigation before a further attempt.
async function correctionSource(client, scope, { id, digest }) {
  const { get, intake, summary, control } = await inspectDelivery(client, scope, id, digest);
  const rejected = intake?.decisions.filter((d) => d.status === 'REJECTED_IDENTIFIER');
  if (rejected?.length !== 1) throw Error('NO_UNIQUE_REJECTION');
  const key = id + '-correction-' + rejected[0].transaction;
  const paths = intakeKeys(key);
  const manifest = 'processing/' + id + '/correction-' + rejected[0].transaction + '.json';
  function check(bytes) {
    const { interchange, replies } = reviewCorrection(
      bytes,
      { sha256: sha(bytes), size: bytes.length },
      summary.form,
      rejected[0],
      id,
    );
    const controls = (first, n) =>
      Array.from({ length: n }, (_, i) => ((Number(first) - 1 + i) % 999999999) + 1);
    const used = controls(senderControl(intake.original, 5), 10);
    if (
      !Number(interchange) ||
      controls(interchange, 4).some((c) => used.includes(c) || c === Number(control))
    )
      throw Error('CORRECTION_CONTROL_REUSED');
    return {
      replies,
      decision: {
        id,
        digest,
        form: summary.form,
        original: intake.original,
        rejected: rejected[0],
        interchange,
        status: 'INTAKE_ACCEPTED',
        next: 'VERIFY_ELIGIBILITY',
      },
    };
  }
  return { paths, manifest, get, check, key };
}

export async function recordCorrection(client, scope, source, bytes) {
  const context = await correctionSource(client, scope, source);
  const correction = await storeIntake(client, scope, context, bytes);
  const receipt = { id: source.id, digest: source.digest, correction };
  await verifyCorrection(client, scope, receipt);
  return receipt;
}

async function storeIntake(client, scope, { paths, manifest, check }, bytes) {
  const { replies, decision } = check(bytes);
  const { put, read, created } = versionedTestFiles(client, scope);
  const keys = paths.map((path) => 'rez-claims-demo/' + path);
  await put(keys[0], bytes);
  await put(keys[1], await read(keys[0]));
  if (!(await read(keys[1])).equals(bytes)) throw Error('CORRECTION_ARCHIVE_MISMATCH');
  for (const [index, reply] of replies.entries()) {
    await put(keys[index + 2], reply.bytes);
    reply.check(await read(keys[index + 2]));
  }
  const evidence = [...created.values()].map((ref) => ({
    version: ref.VersionId,
    sha256: ref.digest,
  }));
  const result = 'rez-claims-demo/' + manifest;
  await put(result, Buffer.from(JSON.stringify({ decision, evidence })));
  return created.get(result).digest;
}

export async function verifyCorrection(client, scope, receipt) {
  const context = await correctionSource(client, scope, receipt);
  return (await readIntake(client, scope, context, receipt.correction)).decision;
}

async function readIntake(client, scope, { paths, manifest, get, check, key }, digest) {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('INVALID_CORRECTION_RECEIPT');
  const { decision, evidence } = JSON.parse(await get(manifest, digest));
  if (!Array.isArray(evidence) || evidence.length !== paths.length)
    throw Error('INVALID_CORRECTION_EVIDENCE');
  const files = [];
  for (const [index, path] of paths.entries()) {
    const ref = evidence[index];
    if (!ref?.version || ref.version === 'null') throw Error('INVALID_CORRECTION_VERSION');
    files.push(await get(path, ref.sha256, ref.version));
  }
  const expected = check(files[0]);
  if (!files[0].equals(files[1]) || !isDeepStrictEqual(expected.decision, decision))
    throw Error('CORRECTION_MISMATCH');
  for (const [index, reply] of expected.replies.entries()) reply.check(files[index + 2]);
  const Prefix = 'rez-claims-demo/exchange/outbound/' + key + '.';
  const listing = await client.send(new ListObjectsV2Command({ ...scope, Prefix, MaxKeys: 4 }));
  if (
    listing.IsTruncated ||
    !isDeepStrictEqual(
      listing.Contents?.map((r) => r.Key).sort(),
      paths
        .slice(2)
        .map((p) => 'rez-claims-demo/' + p)
        .sort(),
    )
  )
    throw Error('CORRECTION_INVENTORY_MISMATCH');
  return { decision, archive: files[1] };
}

export async function verify835(client, scope, id, digest) {
  const { summary, state } = await replayResponses(client, scope, { id, digest });
  return { ...summary, status: state.status };
}

// Every subsequent observation is separate from the original publication.
// The caller retains the ordered receipt digests outside the test bucket.
const receiptKey = (id, n) => 'processing/' + id + '/response-' + n + '.json';
const replyKey = (id, n) => 'exchange/inbound/' + id + '.response-' + n + '.999';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function observe(state, bytes, control) {
  if (!bytes) return { ...state, event: 'PICKED_UP', status: 'AWAITING_999' };
  const hash = sha(bytes);
  if (state.matched === hash) return { ...state, event: 'DUPLICATE' };
  let result;
  try {
    result = match999(bytes, control);
  } catch (error) {
    result = error.message === 'UNMATCHED_999' ? 'UNMATCHED' : 'MALFORMED';
  }
  // A second distinct reply cannot supersede a matched acceptance or rejection.
  if (state.matched) return { ...state, event: result, status: 'CONFLICT' };
  if (result === 'UNMATCHED' || result === 'MALFORMED')
    return { ...state, event: result, status: 'REVIEW_REQUIRED' };
  return { matched: hash, event: result, status: result };
}

async function replayResponses(client, scope, { id, digest, receipts = [] }) {
  if (
    !Array.isArray(receipts) ||
    receipts.length > 100 ||
    receipts.some((hash) => !/^[a-f0-9]{64}$/.test(hash))
  )
    throw Error('INVALID_RECEIPTS');
  const { summary, linked, publishedAt, control, outbound, firstReply, get } = await inspectDelivery(
    client,
    scope,
    id,
    digest,
  );
  if (!outbound && receipts.length) throw Error('NO_RELEASE');
  let previous = digest;
  let state = {
    status: summary.status,
    matched: firstReply && summary.status !== 'REVIEW_REQUIRED' ? sha(firstReply) : null,
  };
  const history = [];
  const responses = [];
  if (firstReply) responses.push('exchange/inbound/' + id + '.999');
  if (summary.status === 'NOT_DUE' || linked) responses.push('exchange/inbound/' + id + '.837');
  for (const [i, hash] of receipts.entries()) {
    const n = i + 1;
    const r = JSON.parse(await get(receiptKey(id, n), hash));
    if (
      r.previous !== previous ||
      r.outbound !== sha(outbound) ||
      r.id !== id ||
      r.sequence !== n ||
      r.control !== control ||
      !Number.isSafeInteger(r.at) ||
      r.at < (history.at(-1)?.at ?? publishedAt ?? 0)
    )
      throw Error('INVALID_RESPONSE_CHAIN');
    if (r.reply === null && state.status !== 'AWAITING_PICKUP') throw Error('UNEXPECTED_PICKUP');
    if (r.reply !== null && (!r.reply?.version || !r.reply.sha256)) throw Error('INVALID_REPLY');
    const bytes = r.reply && (await get(replyKey(id, n), r.reply.sha256, r.reply.version));
    if (bytes) responses.push(replyKey(id, n));
    state = observe(state, bytes, control);
    if (r.status !== state.status || r.event !== state.event) throw Error('INVALID_RESPONSE_DECISION');
    history.push({ at: r.at, event: state.event, status: state.status });
    previous = hash;
  }
  const root = 'rez-claims-demo/';
  for (const [prefix, expected] of [
    ['processing/' + id + '/response-', history.map((_, i) => receiptKey(id, i + 1))],
    ['exchange/inbound/' + id + '.', responses],
  ]) {
    const listing = await client.send(
      new ListObjectsV2Command({ ...scope, Prefix: root + prefix, MaxKeys: 103 }),
    );
    if (
      listing.IsTruncated ||
      !isDeepStrictEqual(
        (listing.Contents ?? []).map((row) => row.Key).sort(),
        expected.map((key) => root + key).sort(),
      )
    )
      throw Error('RESPONSE_INVENTORY_MISMATCH');
  }
  return { history, summary, state, previous, outbound, control, publishedAt };
}

export async function verifyResponses(client, scope, ref, policy) {
  const { history, summary, state, publishedAt } = await replayResponses(client, scope, ref);
  const result = { ...summary, status: state.status, history };
  if (!policy) return result;
  const { replyWindowMs, now = Date.now() } = policy;
  if (
    !Number.isSafeInteger(publishedAt) ||
    !Number.isSafeInteger(now) ||
    now < (history.at(-1)?.at ?? publishedAt) ||
    !Number.isSafeInteger(replyWindowMs) ||
    replyWindowMs < 1 ||
    !Number.isSafeInteger(publishedAt + replyWindowMs)
  )
    throw Error('INVALID_TEST_CLOCK');
  const dueAt = publishedAt + replyWindowMs;
  const matchedAt = history.find((row) => ['ACCEPTED', 'REJECTED'].includes(row.event))?.at;
  // Immediate acknowledgments in the original fixture have no separate receipt time.
  const timing = ['ACCEPTED', 'REJECTED'].includes(summary.status)
    ? 'UNMEASURED'
    : matchedAt !== undefined
      ? matchedAt > dueAt
        ? 'LATE'
        : 'ON_TIME'
      : now > dueAt
        ? 'OVERDUE'
        : 'PENDING';
  return { ...result, dueAt, timing };
}

// Simulation only. Read the already published file and append one pickup or
// response. No path from this capability to payment, publication or posting.
export async function followUp835(client, scope, ref, partner = collect835) {
  const { history, summary, state, previous, outbound, control, publishedAt } = await replayResponses(
    client,
    scope,
    ref,
  );
  if (!outbound) throw Error('NO_RELEASE');
  const sequence = history.length + 1;
  if (sequence > 100) throw Error('REVIEW_REQUIRED');
  const { id, form } = summary;
  let pickedUp = false,
    reply = null;
  await partner(
    {
      pickup: async () => {
        pickedUp = true;
        return Buffer.from(outbound);
      },
      reply: async (bytes) => {
        if (!pickedUp || reply || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 65536)
          throw Error('INVALID_REPLY');
        reply = Buffer.from(bytes);
      },
    },
    form,
  );
  if (!pickedUp || (!reply && state.status !== 'AWAITING_PICKUP')) throw Error('NO_NEW_OBSERVATION');
  const { event, status } = observe(state, reply, control);
  const { put, read, created } = versionedTestFiles(client, scope);
  const key = 'rez-claims-demo/' + receiptKey(id, sequence);
  const at = Date.now();
  if (at < (history.at(-1)?.at ?? publishedAt ?? 0)) throw Error('CLOCK_REGRESSION');
  let evidence = null;
  if (reply) {
    const inbound = 'rez-claims-demo/' + replyKey(id, sequence);
    await put(inbound, reply);
    await read(inbound);
    evidence = { version: created.get(inbound).VersionId, sha256: sha(reply) };
  }
  await put(
    key,
    Buffer.from(
      JSON.stringify({
        id,
        control,
        sequence,
        previous,
        outbound: sha(outbound),
        at,
        event,
        status,
        reply: evidence,
      }),
    ),
  );
  await read(key);
  return { id, digest: ref.digest, receipts: [...(ref.receipts ?? []), created.get(key).digest] };
}

// Revalidate the original run and the pinned rejection before accepting a resend.
// Different keys for the two stages preserve the failed submission and its TA1.
async function senderContext(client, scope, { id, digest, collision }, retry) {
  const { get, intake, summary } = await inspectDelivery(client, scope, id, digest);
  if (!intake) throw Error('MISSING_CONTROL_OWNER');
  const { form } = summary;
  const control = intake.original;
  const previous = { control, sha256: sha(mixed837(form, control)) };
  function stage(resend) {
    const suffix = resend ? 'resend' : 'collision';
    const key = id + '-' + suffix;
    return {
      key,
      get,
      paths: intakeKeys(key).slice(0, resend ? 5 : 3),
      manifest: 'processing/' + id + '/' + suffix + '.json',
      check(bytes) {
        const receipt = { size: bytes.length, sha256: sha(bytes) };
        const { replies, ...result } = reviewSenderFile(bytes, receipt, form, id, previous, resend);
        const parent = resend ? collision : digest;
        return { replies, decision: { id, parent, form, ...result } };
      },
    };
  }
  if (!retry) return stage(false);
  const { archive } = await readIntake(client, scope, stage(false), collision);
  // Rebuild from the pinned archive, changing only the two envelope controls.
  const rows = archive.toString().split('~');
  const isa = rows[0].split('*');
  isa[13] = senderControl(control);
  rows[0] = isa.join('*');
  rows[rows.length - 2] = 'IEA*1*' + isa[13];
  const expected = Buffer.from(rows.join('~'));
  const context = stage(true);
  return {
    ...context,
    check(bytes) {
      if (!bytes.equals(expected)) throw Error('RESEND_ARCHIVE_MISMATCH');
      return context.check(bytes);
    },
  };
}

export async function recordCollision(client, scope, { id, digest }, bytes) {
  const context = await senderContext(client, scope, { id, digest }, false);
  const collision = await storeIntake(client, scope, context, bytes);
  await readIntake(client, scope, context, collision);
  return { id, digest, collision };
}

export async function recordResend(client, scope, { id, digest, collision }, bytes) {
  const source = { id, digest, collision };
  const context = await senderContext(client, scope, source, true);
  const resend = await storeIntake(client, scope, context, bytes);
  const receipt = { ...source, resend };
  await verifyResend(client, scope, receipt);
  return receipt;
}

export async function verifyResend(client, scope, receipt) {
  const context = await senderContext(client, scope, receipt, true);
  return (await readIntake(client, scope, context, receipt.resend)).decision;
}

if (import.meta.main) {
  let client;
  try {
    const verify = process.argv[2] === '--verify' && process.argv.length >= 5;
    const linked = process.argv[2] === '--linked-test';
    if (!verify && (process.argv.length !== 3 || (!linked && process.argv[2] !== '--isolated-test')))
      throw Error('TEST_ONLY');
    const aws = testClient();
    client = aws.client;
    if (verify) {
      const result = await verifyResponses(client, aws.scope, {
        id: process.argv[3],
        digest: process.argv[4],
        receipts: process.argv.slice(5),
      });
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
  } catch (error) {
    if (error.delivery) console.log(JSON.stringify(error.delivery));
    console.error('Test exchange stopped. Inspect isolated test versions before another run.');
    process.exitCode = 1;
  } finally {
    client?.destroy();
  }
}
