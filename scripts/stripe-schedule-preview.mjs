import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { ScheduleReview } from '@rez-claims/contracts';
import { exerciseAmount } from './stripe-schedule-drill.mjs';

// Only exact numeric amounts from supported one-unit shapes. These are
// transport samples, never a determination of coverage or contract terms.
export function previewCents({ flags, section, fields }) {
  if (flags.length) return null;
  const asp = section === 'ASP' && fields.length === 3;
  const visit = section === 'OP' && fields[3] === 'Per Visit';
  const stay = section === 'IP' && ['Per Diem', 'Per Case'].includes(fields[3]);
  if (!asp && !visit && !stay) return null;
  const value = fields[asp ? 2 : 5];
  if (!value || !/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

export async function previewSchedule(input) {
  const { rows } = ScheduleReview.parse(input);
  const counts = { ASP: 0, OP: 0, IP: 0, excluded: 0 };
  for (const row of rows) {
    const cents = previewCents(row);
    if (cents === null) {
      counts.excluded++;
      continue;
    }
    const paid = await exerciseAmount(randomUUID(), cents, cents, cents + 1);
    if (paid !== cents) throw Error('PREVIEW_MISMATCH');
    counts[row.section]++;
  }
  return counts;
}

if (import.meta.main) {
  try {
    const preview = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const counts = await previewSchedule(preview);
    if (counts.excluded === preview.rows.length) throw Error('NO_TESTABLE_RATES');
    console.log('Local transfer and payout checks by section', counts);
  } catch {
    console.error('Schedule preview failed. Check the private review file and supported rate formats.');
    process.exitCode = 1;
  }
}
