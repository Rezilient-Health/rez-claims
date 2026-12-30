import type { CaseRow } from '@rez-claims/contracts';

export function EmployerFilter({ rows, value, change }: {
  rows: CaseRow[];
  value: string;
  change: (value: string) => void;
}) {
  const labels = [...new Set(rows.flatMap(row => row.coverageLabel ? [row.coverageLabel] : []))].sort();
  if (!labels.length && !value) return null;
  const names = new Map(rows.flatMap(row => row.groupName && row.coverageLabel?.startsWith('SYN-')
    ? [[row.coverageLabel, row.groupName] as const] : []));
  const groups = labels.filter(label => label.startsWith('SYN-'));
  const exceptions = labels.filter(label => !label.startsWith('SYN-'));
  const options = (values: string[]) => values.map(label => <option key={label}>{label}</option>);
  return <>
    <select aria-label="Employer coverage" value={value} onChange={e => change(e.target.value)}>
      <option value="">{names.size ? 'All group IDs' : 'All employer groups'}</option>
      {value && !labels.some(label => label === value) && <option value={value}>Unavailable group</option>}
      {!!groups.length && <optgroup label="Employer groups">{options(groups)}</optgroup>}
      {!!exceptions.length && <optgroup label="Coverage exceptions">{options(exceptions)}</optgroup>}
    </select>
    {names.size > 0 && (
      <select aria-label="Employer group name" value={names.has(value) ? value : ''}
        onChange={e => change(e.target.value)}>
        <option value="">All group names</option>
        {[...names].sort(([a, left], [b, right]) => left.localeCompare(right) || a.localeCompare(b))
          .map(([id, name]) => <option key={id} value={id}>{name} · {id}</option>)}
      </select>
    )}
  </>;
}
