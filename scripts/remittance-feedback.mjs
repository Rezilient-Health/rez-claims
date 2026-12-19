import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compareRemittance } from './compare-remittance.mjs';
import { verifyPacket } from './verify-remittance.mjs';

// Keep this offline tool runnable with Node alone. The reference points to
// evidence kept outside the packet. No free-text notes or sign-off fields.
export const reviewChecks = [
  ['FinThrive', 'Sample and controls'],
  ['WakeMed', 'Expected amounts'],
  ['Finance', 'Release and settlement'],
  ['Operations', 'Delivery and pickup'],
  ['WakeMed', 'Test feedback'],
];
const columns = 'type,trigger,reviewer,check,status,evidenceRef,manifestSha256';
const key = (type, trigger, reviewer, check) => [type, trigger, reviewer, check].join(',');

function inventory(manifest) {
  return manifest.runs.flatMap(({ trigger, rows }) =>
    rows.flatMap(({ type }) =>
      reviewChecks.map(([reviewer, check]) => ({ type, trigger, reviewer, check })),
    ),
  );
}

export function feedbackSheet(manifest, hash) {
  const rows = inventory(manifest).map(({ type, trigger, reviewer, check }) =>
    key(type, trigger, reviewer, check) + ',Pending,,' + hash,
  );
  return [columns, ...rows, ''].join('\n');
}

export async function reviewFeedback(read, hash, sheet, amounts) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Supply the saved manifest digest');
  const raw = await read('manifest.json');
  const packet = (name) => name === 'manifest.json' ? raw : read(name);
  const comparison = amounts === undefined ? null : await compareRemittance(packet, hash, amounts);
  if (!comparison) await verifyPacket(packet, hash);
  const manifest = JSON.parse(raw);
  if (manifest.version !== 4) throw Error('Use a version 4 packet with intake and payment history');
  const records = inventory(manifest);
  const expected = new Map(records.map((r) => [key(r.type, r.trigger, r.reviewer, r.check), r]));
  const [header, ...rows] = sheet.replace(/^\uFEFF/, '').replace(/\r?\n$/, '').split(/\r?\n/);
  if (header !== columns || rows.length !== records.length)
    throw Error('Keep the original feedback columns and all case rows');
  for (const [i, line] of rows.entries()) {
    const [type, trigger, reviewer, check, status, reference, digest, ...extra] = line.split(',');
    const id = key(type, trigger, reviewer, check);
    const record = expected.get(id);
    const at = 'Feedback row ' + (i + 2);
    if (!record || extra.length) throw Error(at + ' is duplicated or does not match a case');
    if (digest !== hash) throw Error(at + ' belongs to another packet');
    if (!['Pending', 'Follow-up', 'Reviewed'].includes(status))
      throw Error(at + ' needs Pending, Follow-up or Reviewed');
    if (status === 'Pending' ? reference !== '' : !/^[A-Z][A-Z0-9]{0,15}-[1-9][0-9]{0,11}$/.test(reference))
      throw Error(at + ' needs a ticket key for recorded feedback or a blank reference for Pending');
    record.status = status;
    record.row = i + 2;
    expected.delete(id);
  }
  const pending = records.filter((r) => r.status !== 'Reviewed');
  return { pending, comparison, partnerAcceptance: 'Pending' };
}

if (import.meta.main) {
  try {
    const [folder, hash, feedback, worksheet] = process.argv.slice(2);
    if (process.argv.length < 5 || process.argv.length > 6)
      throw Error('Supply the packet folder, saved digest, feedback CSV and optional amounts CSV');
    const report = await reviewFeedback(
      (name) => readFile(join(folder, name)), hash, await readFile(feedback, 'utf8'),
      worksheet ? await readFile(worksheet, 'utf8') : undefined,
    );
    if (!report.comparison) console.log('Independent amounts worksheet not supplied.');
    for (const { trigger, type, differences } of report.comparison ?? []) {
      console.log(type, trigger, differences.length ? 'Check ' + differences.join(', ') : 'Amounts match');
      if (differences.length) process.exitCode = 1;
    }
    const count = report.pending.length;
    console.log(count + (count === 1 ? ' feedback row' : ' feedback rows') + ' pending or requiring follow-up');
    for (const reviewer of new Set(reviewChecks.map(([name]) => name))) {
      const open = report.pending.filter((item) => item.reviewer === reviewer);
      if (!open.length) continue;
      console.log(reviewer + ' · ' + open.length + ' open');
      for (const { row, type, trigger, check, status } of open)
        console.log(['  Row ' + row, type, trigger, check, status].join(' · '));
    }
    console.log('Partner acceptance pending. References and reviewer authority require human verification.');
  } catch (error) {
    console.error(error instanceof SyntaxError || error instanceof TypeError || error.code
      ? 'Unreadable packet or worksheet' : error.message);
    process.exitCode = 1;
  }
}
