import { PayeeDirectory, PayeeScope } from '@rez-claims/contracts';
import { validNpiChecksum } from './intake.js';

type Source = {
  form: string;
  group: string;
  billingNpi?: string;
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
  const rows = directory.data.rows.filter(
    (r) => r.form === item.form && r.billingNpi === item.billingNpi && r.tin === item.billingTaxId,
  );
  if (!rows.length) return hold('Missing payee mapping');
  let selected: (typeof rows)[number] | undefined;
  for (const line of item.lines) {
    const date =
      line.dates.length === 1
        ? line.dates[0]?.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
        : undefined;
    if (
      !date ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      return hold('Verify service dates');
    const effective = rows.filter((r) => r.start <= date && date <= r.end);
    const match = effective[0];
    if (!match) return hold('No effective payee mapping');
    if (effective.length !== 1 || (selected && selected.mapping !== match.mapping))
      return hold('Conflicting payee mappings');
    if (match.status !== 'approved' || match.approvalRevision !== scope.data.revision)
      return hold('Current mapping approval required');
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
