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

// Independent of the intake parser so a saved packet needs only Node.
// These counts and control values apply only to the two generated samples.
function verifyControls(envelope, index, prefix) {
  const parts = envelope.split('~');
  check(parts.pop() === '' && parts.length === 8, prefix + ' envelope segment count');
  const [isa, gs, st, clm, lx, se, ge, iea] = parts.map((s) => s.split('*'));
  const interchange = String(index + 1).padStart(9, '0');
  check(
    parts[0].length === 105 &&
      isa.length === 17 &&
      isa[0] === 'ISA' &&
      isa[6] === 'SYN'.padEnd(15) &&
      isa[8] === 'TEST'.padEnd(15) &&
      isa[12] === '00501' &&
      isa[13] === interchange &&
      isa[15] === 'T' &&
      parts[7] === 'IEA*1*' + isa[13],
    prefix + ' interchange control or count mismatch',
  );
  check(
    parts[1] === 'GS******9**FIXTURE' && parts[6] === 'GE*1*' + gs[6],
    prefix + ' group control or count mismatch',
  );
  check(
    parts[2] === 'ST*837*01*FIXTURE' && parts[5] === 'SE*4*' + st[2],
    prefix + ' transaction control or count mismatch',
  );
  check(
    clm.length === 3 && clm[0] === 'CLM' && lx.join('*') === 'LX*1',
    prefix + ' claim or line segment mismatch',
  );
  return {
    clm,
    controls: {
      interchange,
      group: gs[6],
      transaction: st[2],
      groups: Number(iea[1]),
      transactions: Number(ge[1]),
      segments: Number(se[1]),
      claims: 1,
      lines: 1,
    },
  };
}

// The drill deliberately publishes before settlement in the initiation run.
// This expectation describes those two examples only, not partner release policy.
function verifyTimeline(row, trigger, prefix) {
  const settle = ['SETTLE', 'local bank', row.paid, null, row.bankReference];
  const sent = ['REMITTANCE_SENT', 'worker'];
  const expected = [
    ['APPROVE', 'simulated reviewer', row.paid, '00000000-0000-4000-8000-000000000001'],
    ['RESERVE', 'simulated approver', row.paid, '00000000-0000-4000-8000-000000000002'],
    ['INITIATE', 'local bank', row.paid],
    ...(trigger === 'INITIATION' ? [sent, settle] : [settle, sent]),
    ['999_ACCEPTED', 'synthetic gateway'],
    ['RECONCILE', 'simulated finance'],
  ];
  const events = row.timeline;
  const validTime = (t) =>
    typeof t === 'string' && Number.isFinite(Date.parse(t)) && new Date(t).toISOString() === t;
  check(
    Array.isArray(events) && events.length === expected.length,
    prefix + ' timeline incomplete',
  );
  for (const [
    i,
    [action, actor, amount = null, actorId = null, bankReference = null],
  ] of expected.entries()) {
    const event = events[i];
    check(
      event?.action === action &&
        event.actor === actor &&
        event.actorId === actorId &&
        event.amount === amount &&
        event.bankReference === bankReference &&
        Number.isSafeInteger(event.revision) &&
        event.revision > 0 &&
        validTime(event.at) &&
        (!i || (event.revision > events[i - 1].revision && event.at >= events[i - 1].at)),
      prefix + ' timeline mismatch at ' + action,
    );
  }
  // The document update and its audit event are distinct writes in one
  // transaction. Bound both by the surrounding workflow steps.
  const publication = trigger === 'INITIATION' ? 3 : 4;
  check(
    validTime(row.sentAt) &&
      validTime(row.respondedAt) &&
      row.sentAt >= events[publication - 1].at &&
      row.sentAt <= events[publication + 1].at &&
      row.respondedAt >= row.sentAt &&
      row.respondedAt >= events[4].at &&
      row.respondedAt <= events[6].at,
    prefix + ' timeline delivery mismatch',
  );
}

export async function verifyPacket(read, expectedHash) {
  const raw = await read('manifest.json');
  const hash = digest(raw);
  if (expectedHash !== undefined) check(hash === expectedHash, 'Manifest digest mismatch');
  const manifest = JSON.parse(raw);
  check(
    manifest.synthetic === true && manifest.unit === 'cents' && manifest.runs?.length === 2,
    'Expected two synthetic runs in cents',
  );
  check([undefined, 2, 3, 4].includes(manifest.version), 'Unsupported packet version');
  if (manifest.version >= 2 || manifest.reviewSha256 !== undefined)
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
      if (manifest.version >= 4 || row.timeline !== undefined) verifyTimeline(row, trigger, prefix);
      if (manifest.version >= 3 || row.intake !== undefined) {
        check(
          row.intake &&
            Object.keys(row.intake).length === 2 &&
            row.intake['999'] &&
            row.intake['277CA'],
          prefix + ' expected intake pair',
        );
        for (const kind of ['999', '277CA']) {
          const artifact = row.intake[kind];
          unique(artifact.documentId, 'intake document');
          const bytes = await read(prefix + '-' + kind + '.json');
          check(digest(bytes) === artifact.sha256, prefix + ' ' + kind + ' intake digest mismatch');
          check(
            isDeepStrictEqual(JSON.parse(bytes), {
              synthetic: true,
              kind,
              receipt: row.receipt,
              accepted: true,
              errors: [],
            }),
            prefix + ' ' + kind + ' intake content mismatch',
          );
        }
      }
      const source = await read(prefix + '-input.json');
      const output = await read(prefix + '-835.json');
      check(digest(source) === row.sourceSha256, prefix + ' input digest mismatch');
      check(digest(output) === row.outputSha256, prefix + ' output digest mismatch');
      const { envelope, companion } = JSON.parse(source);
      const { clm, controls } = verifyControls(envelope, index, prefix);
      if (manifest.version >= 2 || row.controls !== undefined)
        check(isDeepStrictEqual(row.controls, controls), prefix + ' manifest control mismatch');
      const line = companion.lines[0];
      check(
        clm[1] === claim &&
          clm[2] === String(billed) &&
          companion.billType === (type === '837I' ? '13X' : null) &&
          line.revenueCode === (type === '837I' ? 'SYN' : null) &&
          line.codeSystem === 'SYN' &&
          line.serviceDate === '2026-04-10' &&
          companion.type === type &&
          companion.lines.length === 1 &&
          line.code === code &&
          line.billedCents === billed &&
          line.units === '1' &&
          isDeepStrictEqual(line.modifiers, []) &&
          line.sourceSegment === 5 &&
          line.lineNo === 1,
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
          Array.isArray(doc.lines) &&
          doc.lines.length === controls.lines,
        prefix + ' remittance identity or total mismatch',
      );
      const result = doc.lines[0];
      check(
        result.code === code &&
          result.basis === 'PER_UNIT' &&
          result.rate === paid &&
          result.entryId === (type === '837I' ? 'SYN-2' : 'SYN-0') &&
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
