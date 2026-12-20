import { useRef, useState } from 'react';
import type { EdiProfile } from '@rez-claims/contracts';
import { tokenize, type ExamplePosition } from '@rez-claims/x12/examples';
import { EdiInspector } from './EdiInspector.js';
import { position } from './ediFields.js';

type Props = {
  title: string;
  profile: EdiProfile;
  claims: string[];
  remit: string;
  fields: (ExamplePosition & { label?: string })[];
};

export function EdiEvidence({ title, profile, claims, remit, fields }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState<number>();
  const point = selected === undefined ? undefined : fields[selected];
  const raw = point && (point.format === '835' ? remit : claims[point.document]);
  const source = raw ? tokenize(new TextEncoder().encode(raw)) : undefined;
  const row = point && source?.segments[point.segment - 1];
  return <>
    <button className="claim-button" aria-haspopup="dialog" onClick={() => {
      select(0);
      dialog.current?.showModal();
    }}>{title}</button>
    <dialog ref={dialog} className="edi-evidence" aria-label={title} onClose={() => select(undefined)}>
      <div className="popup-heading">
        <strong>{title}</strong>
        <button type="button" className="claim-button" onClick={() => dialog.current?.close()}>Close evidence</button>
      </div>
      <label>Source field
        <select value={selected ?? 0} onChange={e => select(Number(e.target.value))}>
          {fields.map((f,i) => <option key={i} value={i}>
            {f.format}{f.format !== '835' ? ' #' + (f.document + 1) : ''} · Segment {f.segment} · {position(f.tag,f.element)} · {f.label && f.label + ' · '}{f.value}
          </option>)}
        </select>
      </label>
      {point && source && row?.[0] === point.tag && row[point.element] === point.value
        ? <EdiInspector key={selected} profile={profile} evidence={{ source, point }} />
        : <p role="alert">This source position could not be verified.</p>}
    </dialog>
  </>;
}
