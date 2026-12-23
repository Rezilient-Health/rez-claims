import { PayeeEnrollment, PayeeDirectory, PayeeScope } from '@rez-claims/contracts';
import { validNpiChecksum } from './intake.js';

type Source = {
  form: string;
  group: string;
  billingNpi?: string;
  payToAddressPresent?: boolean;
  billingTaxId?: string;
  issues: readonly string[];
  lines: readonly { dates: readonly string[] }[];
};

// A trusted test host supplies scope independently of the 837 and directory.
// No destinations, bank instructions or release capabilities cross this boundary.
export function reviewPayee(item: Source, configuration: unknown, source: unknown) {
  const hold = (reason: string) => ({ owner: 'Finance', reason, paymentAllowed: false }) as const;
  const scope = PayeeScope.safeParse(configuration);
  if (!scope.success) return hold('Payee lookup disabled');
  const directory = PayeeDirectory.safeParse(source);
  if (
    !directory.success ||
    JSON.stringify(directory.data.scope) !== JSON.stringify(scope.data) ||
    item.group !== scope.data.group
  )
    return hold('Verify directory scope');
  if (item.issues.length || !item.lines.length || !['837I', '837P'].includes(item.form))
    return hold('Verify submission');
  if (
    !item.billingNpi ||
    !validNpiChecksum(item.billingNpi) ||
    !item.billingTaxId ||
    !/^\d{9}$/.test(item.billingTaxId) ||
    /^0+$/.test(item.billingTaxId)
  )
    return hold('Verify billing identifiers');
  // The test directory does not attest to alternate pay-to instructions.
  if (item.payToAddressPresent) return hold('Verify pay-to address');
  const rows = directory.data.rows.filter(
    (r) => r.form === item.form && r.billingNpi === item.billingNpi && r.tin === item.billingTaxId,
  );
  let selected: (typeof rows)[number] | undefined;
  for (const [index, line] of item.lines.entries()) {
    const date =
      line.dates.length === 1 && /^\d{8}$/.test(line.dates[0] ?? "")
        ? line.dates[0]?.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
        : undefined;
    if (
      !date ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      return hold('Verify service dates');
    // A validated 837 has consecutive LX numbers. Return only the first
    // blocking line and scoped counts, never candidate identities.
    const blocked = (reason: string, matches: number) => ({
      ...hold(reason),
      mappingCheck: { line: index + 1, date, matches },
    });
    if (!rows.length) return blocked('Missing payee mapping', 0);
    const effective = rows.filter((r) => r.start <= date && date <= r.end);
    const match = effective[0];
    if (!match) return blocked('No effective payee mapping', 0);
    if (effective.length !== 1 || (selected && selected.mapping !== match.mapping))
      return blocked('Conflicting payee mappings', effective.length);
    if (match.status !== 'approved' || match.approvalRevision !== scope.data.revision)
      return blocked('Current mapping approval required', 1);
    selected = match;
  }
  if (!selected) return hold('Verify service dates');
  return {
    ...hold('Independent verification required'),
    payee: selected.payee,
    mapping: selected.mapping,
    revision: scope.data.revision,
  };
}

// Read-only comparison of two independently sourced records. The trusted host
// pins the latest enrollment revision, including changes awaiting approval.
export function compareEnrollment(
  item: Source,
  configuration: unknown,
  directory: unknown,
  current: { revision: string; date: string },
  record: unknown,
) {
  const result = reviewPayee(item, configuration, directory);
  if (!('mapping' in result)) return result;
  const scope = PayeeScope.parse(configuration);
  const entry = PayeeEnrollment.safeParse(record).data;
  const hold = (reason: string) => ({ owner: 'Finance', reason, paymentAllowed: false }) as const;
  if (
    !entry ||
    !current ||
    !PayeeEnrollment.shape.start.safeParse(current.date).success ||
    JSON.stringify(entry.scope) !== JSON.stringify(scope) ||
    entry.mapping !== result.mapping ||
    entry.payee !== result.payee ||
    entry.revision !== current.revision ||
    entry.start > current.date ||
    entry.end < current.date ||
    entry.status !== 'approved'
  )
    return hold('Verify current payee enrollment');
  const decision = entry.decision;
  if (
    !decision ||
    decision.revision !== entry.revision ||
    decision.reviewer.toLowerCase() === entry.preparedBy.toLowerCase()
  )
    return hold('Independent enrollment confirmation required');
  return {
    ...result,
    reason: 'Review funding group',
    enrollmentRevision: entry.revision,
    scope,
    asOf: current.date,
  };
}
