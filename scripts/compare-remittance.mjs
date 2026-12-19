import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { verifyPacket } from './verify-remittance.mjs';

const header = 'type,billedCents,adjustedCents,paidCents,manifestSha256';
const types = ['837P', '837I'];

export function worksheet(hash) {
  return [header, ...types.map((type) => type + ',,,,' + hash), ''].join('\n');
}

// The same two independently supplied expectations apply to both release settings.
// This deliberately accepts only the generated columns and integer cents.
export async function compareRemittance(read, hash, csv) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Supply the separately saved manifest digest');
  const raw = await read('manifest.json');
  await verifyPacket((file) => (file === 'manifest.json' ? raw : read(file)), hash);
  const manifest = JSON.parse(raw);
  const [columns, ...rows] = csv
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/);
  if (columns !== header || rows.length !== 2) throw Error('Use the original two-row worksheet');
  const expected = new Map();
  for (const row of rows) {
    const [type, billed, adjusted, paid, pin, ...extra] = row.split(',');
    if (!types.includes(type) || expected.has(type) || extra.length)
      throw Error('Enter one 837P and one 837I row');
    if (pin !== hash) throw Error('Worksheet belongs to a different packet');
    const fields = [billed, adjusted, paid];
    if (!fields.every((s) => /^(0|[1-9]\d{0,15})$/.test(s) && Number.isSafeInteger(Number(s))))
      throw Error(type + ' needs three nonnegative amounts in whole cents');
    if (BigInt(billed) !== BigInt(adjusted) + BigInt(paid)) throw Error(type + ' does not balance');
    expected.set(type, { billed: Number(billed), adjusted: Number(adjusted), paid: Number(paid) });
  }
  return manifest.runs.flatMap((run) =>
    run.rows.map((row) => {
      const amounts = expected.get(row.type);
      const differences = Object.keys(amounts).filter((key) => amounts[key] !== row[key]);
      return { trigger: run.trigger, type: row.type, differences };
    }),
  );
}

if (import.meta.main) {
  try {
    const [folder, hash, file] = process.argv.slice(2);
    if (process.argv.length !== 5)
      throw Error('Supply the packet folder, saved manifest digest and completed worksheet');
    const result = await compareRemittance(
      (name) => readFile(join(folder, name)),
      hash,
      await readFile(file, 'utf8'),
    );
    for (const { trigger, type, differences } of result) {
      if (differences.length) process.exitCode = 1;
      console.log(
        trigger,
        type,
        differences.length ? 'Check ' + differences.join(', ') : 'Amounts match',
      );
    }
    console.log(
      'Synthetic comparison only. Independent review and partner acceptance remain open.',
    );
  } catch (error) {
    console.error(
      error instanceof SyntaxError || error instanceof TypeError || error.code
        ? 'Unreadable packet or worksheet'
        : error.message,
    );
    process.exitCode = 1;
  }
}
