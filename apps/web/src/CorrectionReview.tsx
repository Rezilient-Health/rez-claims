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
  if (last.adjustment?.kind === 'CORRECT_POSTING') {
    const approved = last.adjustment;
    const current = row.exposure?.adjustment;
    const proof = record.postingConfirmation;
    const ready = row.exposure?.postingCandidate === record.requestId && current;
    const money = (cents: number) =>
      (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    if (proof && !proof.current)
      return (
        <p>
          Posting {proof.reference} was confirmed on {new Date(proof.recordedAt).toLocaleString()}.
          Evidence changed. Refer to Finance before proceeding.
        </p>
      );
    if (!ready)
      return (
        <p>
          Await a verified posting of {money(approved.paid)} with a new reference for trace{' '}
          {approved.trace}. No replacement 835 is needed.
        </p>
      );
    const variance = approved.expected - approved.paid;
    return (
      <>
        <div className="finance-comparison">
          <b>{proof ? 'Posting confirmed' : 'Verify corrected posting'}</b>
          <span>
            Previous · {approved.posting} · {money(approved.posted)}
          </span>
          <span>
            Corrected · {ready.posting} · {money(ready.posted)}
          </span>
          <span>
            Bank and 835 · {approved.trace} · {money(approved.paid)}
          </span>
          {proof && <small>{new Date(proof.recordedAt).toLocaleString()}</small>}
        </div>
        {variance !== 0 && (
          <p>
            Finance must review a separate {money(Math.abs(variance))}{' '}
            {variance > 0 ? 'shortfall' : 'overpayment'} against the fee schedule. No transfer or
            new 835 is authorized.
          </p>
        )}
        {!proof && (
          <>
            <label className="schedule-check">
              <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} />I
              verified the corrected posting against the bank trace and 835.
            </label>
            <button
              type="button"
              className="claim-button"
              disabled={disabled || !checked}
              onClick={() =>
                save({
                  action: 'CONFIRM_POSTING',
                  taskId: row.taskId,
                  fingerprint: row.fingerprint,
                  requestId: record.requestId,
                  sequence: record.events.length,
                  confirmed: true,
                })
              }
            >
              Confirm corrected posting
            </button>
          </>
        )}
        {proof && (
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
      </>
    );
  }
  if (!chain)
    return (
      <p>
        {!last.current
          ? 'The evidence changed. Refer the earlier authorization to Finance.'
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
