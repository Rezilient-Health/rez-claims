import { GetObjectCommand } from '@aws-sdk/client-s3';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { buildTestRemittance, inspectEnvelope } from '@rez-claims/x12';
import { exampleRemittance } from '@rez-claims/x12/examples';
import { collect835 } from './partner-835.mjs';
import { testClient, versionedTestFiles } from './synthetic-exchange.mjs';

// This test profile echoes the interchange control in the reply. Production
// correlation, acknowledgment requirements and deadlines await partner sign-off.
export function match999(bytes, control) {
  const { segments: rows } = inspectEnvelope(bytes, { usage: 'T', versions: ['005010X231A1'] });
  const [isa, gs, st, group, transaction, result, summary] = rows;
  if (rows.length !== 10 || isa[6].trim() !== 'SYN-PARTNER' || isa[8].trim() !== 'SYN-REZ' ||
      isa[13] !== control || gs[1] !== 'FA' || gs[2] !== 'SYN-INBOX' || gs[3] !== 'SYN-CLAIMS' ||
      st[1] !== '999' || st[3] !== gs[8] || group.join('*') !== 'AK1*HP*1*005010X221A1' ||
      transaction.join('*') !== 'AK2*835*0001') throw Error('UNMATCHED_999');
  if (result.join('*') === 'IK5*A' && summary.join('*') === 'AK9*A*1*1*1') return 'ACCEPTED';
  if (result.join('*') === 'IK5*R' && summary.join('*') === 'AK9*R*1*1*0') return 'REJECTED';
  throw Error('INCONSISTENT_999');
}

export async function exercise835(client, scope, form, partner = collect835) {
  if (!['837I','837P'].includes(form)) throw Error('TEST_FORM_REQUIRED');
  const id = randomUUID();
  const {batch, profile} = exampleRemittance(form);
  const control = String(randomInt(1, 1000000000)).padStart(9, '0');
  batch.control = profile.payment.control = control;
  const bytes = Buffer.from(buildTestRemittance(batch, profile));
  const {created, put, read} = versionedTestFiles(client, scope);
  const root = 'rez-claims-demo/';
  const archive = root + 'archive/raw/' + id + '.835';
  const output = root + 'exchange/outbound/' + id + '.835';
  const response = root + 'exchange/inbound/' + id + '.999';
  await put(archive, bytes);
  await put(output, await read(archive));
  let pickedUp = false;
  await partner({
    pickup: async () => {
      const file = await read(output);
      pickedUp = true;
      return file;
    },
    reply: async ack => {
      if (!pickedUp || !Buffer.isBuffer(ack) || !ack.length || ack.length > 65536)
        throw Error('INVALID_REPLY');
      await put(response, ack);
    },
  }, form);
  const status = !pickedUp ? 'AWAITING_PICKUP' : !created.has(response) ? 'AWAITING_999'
    : match999(await read(response), control);
  const report = {
    id, form, control, pickedUp, status, trace: batch.trace, cents: batch.amount,
    claims: batch.claims.map(c => ({reference:c.reference, cents:c.paid, services:c.lines.length})),
    evidence: [...created].map(([key, ref]) => ({key, version:ref.VersionId, sha256:ref.digest})),
  };
  const manifest = root + 'processing/' + id + '/835.json';
  await put(manifest, Buffer.from(JSON.stringify(report)));
  await read(manifest);
  return {id, form, status, pickedUp, manifest, cents:report.cents, digest:created.get(manifest).digest};
}

// Start with a digest retained outside S3. Never use object paths from a manifest.
export async function verify835(client, scope, id, digest) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
      !/^[a-f0-9]{64}$/.test(digest)) throw Error('INVALID_TEST_REFERENCE');
  async function get(suffix, sha, version) {
    const obj = await client.send(new GetObjectCommand({
      ...scope, Key:'rez-claims-demo/' + suffix, VersionId:version,
    }));
    if (!obj.VersionId || obj.VersionId === 'null' || (version && obj.VersionId !== version) ||
        !Number.isSafeInteger(obj.ContentLength) || obj.ContentLength < 1 || obj.ContentLength > 65536) {
      obj.Body?.destroy?.();
      throw Error('VERSION_MISMATCH');
    }
    const bytes = Buffer.from(await obj.Body.transformToByteArray());
    if (createHash('sha256').update(bytes).digest('hex') !== sha) throw Error('CHECKSUM_MISMATCH');
    return bytes;
  }
  const report = JSON.parse(await get('processing/' + id + '/835.json',digest));
  const {form,control,evidence} = report;
  if (report.id !== id || !['837P','837I'].includes(form) || !/^\d{9}$/.test(control) ||
      !report.pickedUp || evidence.length !== 3) throw Error('INCOMPLETE_EVIDENCE');
  const files = [];
  for (const [index, suffix] of ['archive/raw/' + id + '.835','exchange/outbound/' + id + '.835',
    'exchange/inbound/' + id + '.999'].entries()) {
    const {key,sha256,version} = evidence[index];
    if (!version || key !== 'rez-claims-demo/' + suffix) throw Error('INVALID_EVIDENCE');
    files.push(await get(suffix,sha256,version));
  }
  const {batch,profile} = exampleRemittance(form);
  batch.control = profile.payment.control = control;
  if (!files[0].equals(files[1]) || !files[1].equals(buildTestRemittance(batch,profile)) ||
      report.trace !== batch.trace || report.cents !== batch.amount ||
      !isDeepStrictEqual(report.claims,batch.claims.map(c=>({
        reference:c.reference,cents:c.paid,services:c.lines.length,
      }))) || report.status !== match999(files[2],control)) throw Error('EVIDENCE_MISMATCH');
  return {id,form,claims:report.claims.length,cents:report.cents,status:report.status};
}

if (import.meta.main) {
  let client;
  try {
    const verify = process.argv[2] === '--verify' && process.argv.length === 5;
    if (!verify && (process.argv.length !== 3 || process.argv[2] !== '--isolated-test'))
      throw Error('TEST_ONLY');
    const aws = testClient();
    client = aws.client;
    if (verify) {
      const result = await verify835(client, aws.scope, process.argv[3], process.argv[4]);
      console.log(JSON.stringify(result));
      if (result.status !== 'ACCEPTED') process.exitCode = 2;
    } else for (const form of ['837P','837I']) {
      const result = await exercise835(client, aws.scope, form);
      console.log(JSON.stringify(result));
      if (result.status !== 'ACCEPTED') throw Error('REVIEW_REQUIRED');
    }
  } catch {
    console.error('Test exchange stopped. Inspect isolated test versions before another run.');
    process.exitCode = 1;
  } finally {
    client?.destroy();
  }
}
