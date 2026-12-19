import { IntakePreview, needsVerification } from './IntakePreview.js';
import { controlCases, controlExamplesById, type IntakeResponse } from '@rez-claims/contracts';
import { useState } from 'react';

type Receipt = IntakeResponse['receipts'][number];
type Example = typeof controlCases[number];
const titles = {
  initial: 'First file',
  repeat: 'Same content',
  changed: 'Changed reference',
  distinct: 'New control',
};

function finding(row: Receipt | undefined, rows: Receipt[]) {
  if (!row) return ['Awaiting file', 'No matching receipt yet.', 'tone1'];
  if (needsVerification(row))
    return ['Check evidence', 'The recorded outcome could not be verified.', 'tone2'];
  const related = row.duplicateOf ?? row.testControl?.conflictWith;
  const prior = rows.find((r) => r.id === related);
  if (related && (!prior || prior === row || prior.duplicateOf))
    return ['Check link', 'The original receipt could not be verified.', 'tone2'];
  if (row.duplicateOf)
    return ['Duplicate', 'The archived bytes match the original. No second submission is needed.', 'tone0'];
  if (!row.testControl)
    return ['Archived', 'Waiting for the worker to check this control number.', 'tone1'];
  if (row.testControl.conflictWith)
    return ['Control reused', 'Different content used a registered control. Review the original with Intake before requesting a correction.', 'tone2'];
  return ['Registered', 'This receipt registered the control number. Claim mapping is still pending.', 'tone3'];
}

export function ControlComparison({ rows, open }: { rows: Receipt[]; open: (row: Receipt) => void }) {
  const [choice, choose] = useState<Example>('changed');
  const samples = rows.filter((row) => row.controlExample);
  if (!samples.length) return null;
  const selected = samples.find((row) => row.controlExample === choice);
  const [status, explanation, tone] = finding(selected, rows);
  const related = selected?.duplicateOf ?? selected?.testControl?.conflictWith;
  const other = selected && needsVerification(selected) ? undefined : rows.find((row) => row.id === related);
  const comparison = other ?? samples.find((row) => row.controlExample === 'initial');
  const before = comparison?.controlExample && controlExamplesById[comparison.controlExample];
  const after = controlExamplesById[choice];
  const compare = before && selected && !needsVerification(selected) && comparison !== selected && (!related || other);
  return (
    <details className="control-comparison panel">
      <summary>Compare test submissions · {samples.length} of 4 received</summary>
      <p>Each generated 837 contains one professional claim and one facility claim. Choose a file to inspect its intake result.</p>
      <div className="control-options">
        {controlCases.map((id) => {
          const receipt = samples.find((r) => r.controlExample === id);
          return (
            <button key={id} aria-pressed={choice === id} onClick={() => choose(id)}>
              <strong>{titles[id]}</strong>
              <span>{finding(receipt, rows)[0]}</span>
            </button>
          );
        })}
      </div>
      <div className="control-outcome" aria-live="polite">
        <span className={'badge ' + tone}>{status}</span>
        <p>{explanation}</p>
        {selected && (
          <>
            {compare && <small>Compared with {related ? 'the linked original' : 'the first file'}</small>}
            <dl>
              <div><dt>Control number</dt><dd>
                {compare && before.control !== after.control && <span>{before.control} → </span>}
                {after.control}
              </dd></div>
              <div><dt>837P reference</dt><dd>FIRST</dd></div>
              <div><dt>837I reference</dt><dd>
                {compare && before.facility !== after.facility && <span>{before.facility} → </span>}
                {after.facility}
              </dd></div>
            </dl>
            <IntakePreview row={selected} />
            <div className="control-actions">
              <button className="claim-button primary" onClick={() => open(selected)}>Inspect receipt</button>
              {other && other !== selected && !other.duplicateOf && (
                <button className="claim-button" onClick={() => open(other)}>Inspect linked original</button>
              )}
            </div>
          </>
        )}
      </div>
    </details>
  );
}
