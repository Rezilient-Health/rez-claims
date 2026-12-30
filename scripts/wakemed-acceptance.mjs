// Local synthetic inputs only. Expected amounts are independently specified in cents.
import { file } from './schedule-task-fixtures.mjs';
const office = 'office';
const ed = 'outpatient';
const inpatient = 'room';
export const cases = [
  // worksheet, component, base, procedure or revenue, routed member, expected route, fixture allowance
  ['01', 'nonengaged', office, '99213', '01', 'absent'],
  ['02', 'admission', inpatient, '0120', '02', 'contract'],
  ['02', 'included', office, '99213', '02', 'review', 1000],
  ['02', 'excluded', office, '99213', '02', 'tpa'],
  ['03A', 'office', office, '99213', '03', 'review', 1000],
  ['03A', 'procedure', office, '52000', '03', 'contract'],
  ['03B', 'ct-pb', office, '74177:26', '03', 'contract'],
  ['03B', 'ct-hb', ed, '0350', '03', 'contract'],
  ['04', 'infusion', ed, '0260', '04', 'contract'],
  ['04', 'supplies', ed, '0270', '04', 'contract'],
  ['04', 'carveout', ed, '0636', '04', 'contract'],
  ['04', 'excluded', ed, '0250', '04', 'tpa'],
  ['05', 'delivery', inpatient, '0112', '05', 'contract'],
  ['05', 'extra-days', inpatient, '0122', '05', 'contract'],
  ['05', 'nicu', 'institutional-dependent', '0174', '05', 'enrollment'],
  ['05', 'stop-loss', inpatient, '0112', '05', 'contract'],
  ['06', 'ed', ed, '0450', '06', 'review', 1000],
  ['06', 'included', office, '99213', '06', 'review', 1000],
  ['06', 'weppa', office, '99283', '06', 'tpa'],
  ['07', 'ed', ed, '0450', '07', 'bundled'],
  ['07', 'admit', inpatient, '0120', '07', 'contract'],
  ['07', 'cardiology', office, '93010', '07', 'contract'],
  ['07', 'weppa', office, '99283', '07', 'tpa'],
  ['08', 'per-diem', inpatient, '0118', '08', 'provisional'],
  ['08', 'drg', inpatient, '0118', '08', 'provisional'],
].map(([sheet, name, base, service, member, route, expectedCents = null]) => ({
  scenario: 'SCN-' + sheet,
  name,
  base,
  service,
  subscriber: 'SYN-M' + member,
  route,
  expectedCents,
  encounter: 'SYN-' + sheet + (name === 'nicu' ? '-NEWBORN' : ''),
  reference: 'SYN-' + sheet + '-' + name.toUpperCase(),
}));

function envelope(text, number) {
  const control = String(number).padStart(9, '0');
  const count = text.slice(text.indexOf('ST*837'), text.indexOf('~SE*')).split('~').length + 1;
  return Buffer.from(text.replaceAll(text.split('*')[13], control).replace(/~SE\*\d+/, '~SE*' + count));
}

export function specimen(row) {
  const index = cases.indexOf(row);
  if (index < 0) throw new Error('Unknown acceptance case');
  const { base, reference, subscriber, service, name, route } = row;
  let text = String(file(base))
    .replace('SYN-PROVIDER', route === 'tpa' ? '0000000007' : '0000000006')
    .replace('MI*SYN-SUB~', 'MI*' + subscriber + '~')
    .replaceAll(/SYN-\d{9}/g, reference);
  if (base === office) text = text.replace('HC:99213', 'HC:' + service);
  else {
    const hc = { '0350': '74177', '0260': '96365', '0636': 'J0000', '0450': '99283' }[service];
    text = text.replace(/SV2\*\d{4}\*[^*]*/, 'SV2*' + service + '*' + (hc ? 'HC:' + hc : ''));
  }
  if (name === 'weppa') text = text.replace('11:B:1', '23:B:1');
  if (name === 'nicu') text = text.replace('13:A:1', '11:A:1').replace('20150101', '20261208');
  if (name === 'drg') text = text.replace('~LX*', '~HI*DR:999~LX*');
  if (name === 'stop-loss') text = text.replaceAll('100.25', '99999.99');
  if (name === 'extra-days' || name === 'per-diem') text = text.replace('UN*1~', 'DA*2~');
  if (row.scenario === 'SCN-03B') text = text.replaceAll('20261208', '20261209');
  return envelope(text, 41001 + index);
}

export function mixed(base) {
  if (![office, ed].includes(base)) throw new Error('Unexpected form');
  const text = String(file(base)).replace('SYN-PROVIDER', '0000000006');
  const start = text.indexOf('HL*2*1*22'),
    end = text.indexOf('SE*');
  const block = text.slice(start, end);
  const claim = (suffix) =>
    block.replaceAll(/SYN-\d{9}/g, 'SYN-WP-' + suffix).replace('SYN-SUB', 'SYN-' + suffix);
  return envelope(
    text.slice(0, start) + claim('GOOD') + claim('OUT').replace('HL*2', 'HL*3') + text.slice(end),
    base === office ? 42001 : 42002,
  );
}
