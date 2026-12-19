import { useState } from 'react';
import { labGroups, mapLabEmployee } from '@rez-claims/domain/employee-mapping';

const cases = [
  ...Array.from(labGroups, ([group, role]) => ({
    label: 'Employee · ' + role,
    kind: 'employee',
    groups: [group],
  })),
  { label: 'Employee · no group', kind: 'employee', groups: [] },
  { label: 'Employee · unknown group', kind: 'employee', groups: ['lab-other'] },
  {
    label: 'Employee · conflicting groups',
    kind: 'employee',
    groups: ['lab-review', 'lab-finance'],
  },
  { label: 'Partner · file exchange only', kind: 'partner', groups: ['lab-admin'] },
];
export function EmployeeMapping() {
  const [index, select] = useState(0);
  const sample = cases[index]!;
  const result = mapLabEmployee(sample.kind, sample.groups);
  return (
    <>
      <h3>Preview employee access</h3>
      <p>
        Test fictional directory groups. This check leaves your session unchanged and does not
        contact Okta.
      </p>
      <div className="tools">
        <select
          aria-label="Directory example"
          value={index}
          onChange={(e) => select(Number(e.target.value))}
        >
          {cases.map((example, i) => (
            <option key={example.label} value={i}>
              {example.label}
            </option>
          ))}
        </select>
      </div>
      <div className="op-line">
        <span>Claims groups</span>
        <b>{sample.groups.join(', ') || 'None'}</b>
      </div>
      <div className="op-line" role="status">
        <b>{result.role ? 'Role granted · ' + result.role : 'Access denied'}</b>
        <span>{result.reason}</span>
      </div>
    </>
  );
}
