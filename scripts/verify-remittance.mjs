import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
function check(ok, message) {
  if (!ok) throw Error(message);
}

// Offline expectations from docs/REMITTANCE_REVIEW.md. Do not use pricing code
// to derive the expected output of the system under review.
const cases = [
  ['professional', '837P', 'VISIT', 30000, 17500, 12500],
  ['facility', '837I', 'SITE', 60000, 20000, 40000],
];

export async function verifyPacket(read, expectedHash) {
  const raw = await read('manifest.json');
  const hash = digest(raw);
  if (expectedHash !== undefined) check(hash === expectedHash, 'Manifest digest mismatch');
  const manifest = JSON.parse(raw);
  check(
    manifest.synthetic === true && manifest.unit === 'cents' && manifest.runs?.length === 2,
    'Expected two synthetic runs in cents',
  );
  if (manifest.reviewSha256 !== undefined)
    check(
      digest(await read('review.html')) === manifest.reviewSha256,
      'Review page digest mismatch',
    );
  const seen = new Set();
  function unique(id, field) {
    check(
      typeof id === 'string' && uuid.test(id) && !seen.has(id.toLowerCase()),
      'Invalid or reused ' + field,
    );
    seen.add(id.toLowerCase());
  }
  for (const trigger of ['INITIATION', 'SETTLEMENT']) {
    const run = manifest.runs.find((r) => r.trigger === trigger);
    check(run?.rows?.length === 2, trigger + ' requires two cases');
    unique(run.id, 'run');
    for (const [index, [scenario, type, code, billed, adjusted, paid]] of cases.entries()) {
      const prefix = trigger.toLowerCase() + '-' + type;
      const row = run.rows.find((r) => r.type === type);
      const claim = 'SYN-' + run.id + '-' + index;
      check(
        row?.scenario === scenario &&
          row.claim === claim &&
          row.code === code &&
          row.billed === billed &&
          row.adjusted === adjusted &&
          row.paid === paid &&
          row.response === '999_ACCEPTED' &&
          row.payment === 'RECONCILED',
        prefix + ' manifest result mismatch',
      );
      for (const key of ['receipt', 'trace', 'documentId', 'bankReference']) unique(row[key], key);
      const source = await read(prefix + '-input.json');
      const output = await read(prefix + '-835.json');
      check(digest(source) === row.sourceSha256, prefix + ' input digest mismatch');
      check(digest(output) === row.outputSha256, prefix + ' output digest mismatch');
      const { envelope, companion } = JSON.parse(source);
      const segments = envelope.split('~').map((s) => s.split('*'));
      const claims = segments.filter((s) => s[0] === 'CLM');
      const line = companion.lines[0];
      check(
        claims.length === 1 &&
          claims[0][1] === claim &&
          claims[0][2] === String(billed) &&
          companion.type === type &&
          companion.lines.length === 1 &&
          line.code === code &&
          line.billedCents === billed &&
          line.units === '1' &&
          line.modifiers.length === 0 &&
          segments[line.sourceSegment - 1]?.[0] === 'LX' &&
          segments[line.sourceSegment - 1]?.[1] === String(line.lineNo),
        prefix + ' submitted service mismatch',
      );
      const doc = JSON.parse(output);
      check(
        doc.synthetic === true &&
          doc.kind === '835' &&
          doc.claim === claim &&
          doc.documentId === row.documentId &&
          doc.trace === row.trace &&
          doc.amount === paid &&
          doc.lines.length === 1,
        prefix + ' remittance identity or total mismatch',
      );
      const result = doc.lines[0];
      check(
        result.code === code &&
          result.units === line.units &&
          result.serviceDate === line.serviceDate &&
          isDeepStrictEqual(result.modifiers, line.modifiers) &&
          result.billed === billed &&
          result.paid === paid &&
          result.adjustment === adjusted &&
          result.paid + result.adjustment === result.billed &&
          !result.hold,
        prefix + ' remittance service mismatch',
      );
    }
  }
  return hash;
}

if (import.meta.main) {
  const [folder, expected] = process.argv.slice(2);
  try {
    check(
      folder && process.argv.length <= 4,
      'Supply the synthetic packet folder and optional manifest digest',
    );
    const hash = await verifyPacket((file) => readFile(join(folder, file)), expected);
    console.log('Verified four synthetic cases across two triggers. Manifest SHA-256 ' + hash);
    if (!expected) console.log('Internal consistency only. No saved manifest digest supplied.');
  } catch (error) {
    console.error(
      error instanceof SyntaxError || error instanceof TypeError || error.code
        ? 'Unreadable or invalid remittance packet'
        : error.message,
    );
    process.exitCode = 1;
  }
}
