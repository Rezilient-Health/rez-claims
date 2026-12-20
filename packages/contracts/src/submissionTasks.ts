import type { decisionLibrary } from './decisionPolicy.js';

// Normalized intake facts only. No patient identifiers or model output select a task.
type Facts = {
  form: '837P' | '837I' | '837D';
  frequency: string;
  facility: string;
  prior: readonly string[];
  ordinal: number;
  transaction: number;
  issues: readonly string[];
  dependent: boolean;
  provider: boolean;
  authorization: boolean;
  drugDetail: boolean;
  subscriber: boolean;
  patient: boolean;
  order: string;
  otherCoverage: boolean;
  cents: number;
  lines: readonly {
    number: string;
    code: string;
    revenue: string;
    unitBasis: string;
    modifiers: readonly string[];
    units: string;
    pos: string;
    dates: readonly string[];
  }[];
};
export const submissionChecks = [
  'unsupported',
  'repair',
  'identity',
  'provider',
  'coordination',
  'prior',
  'replace',
  'void',
  'interim',
  'late',
  'nonpayment',
  'dependent',
  'inpatient',
  'outpatient',
  'professional',
  'modifier',
  'units',
  'telehealth',
  'span',
  'zero',
  'authorization',
  'time',
  'transport',
  'lab',
  'revenue',
  'basis',
  'drug',
] as const;
type Check = (typeof submissionChecks)[number];
export function submissionTasks(item: Facts, library: ReturnType<typeof decisionLibrary>) {
  const work = new Map<Check, string[]>();
  function add(check: Check, line?: string) {
    const lines = work.get(check) ?? [];
    if (line && !lines.includes(line)) lines.push(line);
    work.set(check, lines);
  }
  const institutional = item.form === '837I';
  const unsupported =
    item.form === '837D' ||
    !(institutional ? ['0', '1', '2', '3', '4', '5', '7', '8'] : ['1', '7', '8']).includes(
      item.frequency,
    ) ||
    (institutional && !['11', '13'].includes(item.facility));
  if (unsupported) add('unsupported');
  if (item.form !== '837D') {
    if (item.issues.length || !['P', 'S', 'T'].includes(item.order)) add('repair');
    if (!item.subscriber || !item.patient) add('identity');
    if (!item.provider) add('provider');
    if (item.order !== 'P' || item.otherCoverage) add('coordination');
    if (item.drugDetail) add('drug');
    const correction = ['7', '8'].includes(item.frequency);
    if (correction ? item.prior.length !== 1 || !item.prior[0] : item.prior.length !== 0)
      add('prior');
    if (!unsupported) {
      switch (item.frequency) {
        case '7':
          add('replace');
          break;
        case '8':
          add('void');
          break;
        case '2':
        case '3':
        case '4':
          add('interim');
          break;
        case '5':
          add('late');
          break;
        case '0':
          add('nonpayment');
          break;
        case '1':
          if (item.dependent) add('dependent');
          add(
            institutional ? (item.facility === '11' ? 'inpatient' : 'outpatient') : 'professional',
          );
          break;
      }
      if (item.frequency !== '8') {
        if (item.authorization) add('authorization');
        for (const l of item.lines) {
          if (l.unitBasis === 'MJ') add('time', l.number);
          else if (l.unitBasis !== 'UN') add('basis', l.number);
          if (['41', '42'].includes(l.pos)) add('transport', l.number);
          if (l.pos === '81') add('lab', l.number);
          if (l.revenue && !l.code) add('revenue', l.number);
          if (l.modifiers.length) add('modifier', l.number);
          if (l.unitBasis === 'UN' && Number(l.units) !== 1) add('units', l.number);
          if (['02', '10'].includes(l.pos)) add('telehealth', l.number);
          if (l.dates.length === 2) add('span', l.number);
        }
        if (item.cents === 0) add('zero');
      }
    }
  }
  const tasks = [...work].map(([check, lines]) => {
    const key = 'submission/' + check;
    return { key, lines, ...library.instruction(key) };
  });
  const primary = tasks[0];
  if (!primary) throw Error('UNCLASSIFIED_SUBMISSION');
  return {
    transaction: item.transaction,
    ordinal: item.ordinal,
    primary,
    remaining: tasks.slice(1),
    paymentAllowed: false as const,
  };
}
