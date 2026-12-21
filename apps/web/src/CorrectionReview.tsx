import { CsvDownload } from './CsvDownload.js';
import { useRef, useState } from 'react';
import type { ScheduleInbox, ScheduleCommand, CorrectionChain } from '@rez-claims/contracts';
import { EdiInspector, readTest } from './EdiInspector.js';
type Row = ScheduleInbox['rows'][number];
const labels = { original: 'Original', reversal: 'Reversal', subsequent: 'Replacement' };
export function CorrectionReview({
  row,
  record,
  disabled,
  save,
}: {
  row: Row;
  record: NonNullable<Row['disputes']>[number];
  disabled: boolean;
  save: (cmd: ScheduleCommand) => void;
}) {
  const [notice, notify] = useState('');
  const [checked, set] = useState(false);
  const [selected, select] = useState<keyof CorrectionChain>();
  const dialog = useRef<HTMLDialogElement>(null);
  const last = record.events.at(-1)!;
  const chain = record.staged?.chain ?? (last.current ? row.exposure?.chain : undefined);
  if (!chain)
    return (
      <p>
        {!last.current
          ? 'The evidence changed. Refer the earlier authorization to Finance.'
          : last.adjustment?.kind === 'CORRECT_POSTING'
            ? 'Finance must confirm the posting correction. No replacement 835 is needed.'
            : 'Await verified original, reversal and replacement files from Finance before staging.'}
      </p>
    );
  return (
    <>
      <b>{record.staged ? 'Linked 835s staged' : 'Review linked 835s'}</b>
      {record.staged && <small>{new Date(record.staged.recordedAt).toLocaleString()}</small>}
      {(Object.keys(labels) as (keyof CorrectionChain)[]).map((k) => (
        <div className="finance-comparison" key={k}>
          <b>
            {labels[k]} ·{' '}
            {(chain[k].amount / 100).toLocaleString('en-US', {
              style: 'currency',
              currency: 'USD',
            })}
          </b>
          <small>
            {chain[k].reference} · Trace {chain[k].trace}
          </small>
          <button
            type="button"
            className="claim-button"
            aria-haspopup="dialog"
            onClick={() => {
              select(k);
              dialog.current?.showModal();
            }}
          >
            Inspect {labels[k].toLowerCase()} 835
          </button>
        </div>
      ))}
      <dialog
        className="edi-evidence"
        ref={dialog}
        aria-label="Linked remittance"
        onClose={() => select(undefined)}
      >
        <div className="popup-heading">
          <strong>{selected && labels[selected]} 835</strong>
          <button type="button" className="claim-button" onClick={() => dialog.current?.close()}>
            Close analysis
          </button>
        </div>
        {selected && (
          <EdiInspector
            key={selected}
            evidence={{
              source: readTest(new TextEncoder().encode(chain[selected].document)),
              point: { segment: 7, element: 4, tag: 'CLP', format: '835' },
            }}
          />
        )}
      </dialog>
      {!record.staged && (
        <>
          <label className="schedule-check">
            <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} />I
            verified the reversal and replacement against the authorized adjustment.
          </label>
          <button
            className="claim-button"
            type="button"
            disabled={disabled || !checked}
            onClick={() =>
              save({
                action: 'STAGE_CORRECTION',
                taskId: row.taskId,
                requestId: record.requestId,
                sequence: record.events.length,
                confirmed: true,
                fingerprint: row.fingerprint,
              })
            }
          >
            Stage linked 835s
          </button>
        </>
      )}
      {record.staged && (
        <CsvDownload
          className="claim-button"
          path={'/api/correction-audit.csv?request=' + record.requestId}
          filename={'correction-audit-' + record.requestId + '.csv'}
          label="Download correction audit"
          notify={notify}
          refresh={() => notify('Refresh the Finance queue before retrying.')}
        />
      )}
      {notice && <p role="alert">{notice}</p>}
      <small>Internal records only. No files are sent or funds moved.</small>
    </>
  );
}
