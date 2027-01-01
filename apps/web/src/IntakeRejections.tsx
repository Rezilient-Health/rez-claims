import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { IntakeRejections } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';

export function IntakeRejectionReport({ policy }: { policy: string }) {
  const [opened, show] = useState(false);
  const { read, confirm } = useWorkspaceEvidence();
  const result = useQuery({
    queryKey: ['intake-rejections', policy],
    enabled: opened,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const response = await read('/api/intake-rejections', { signal });
      if (!response.ok) throw Error();
      const report = IntakeRejections.parse(await response.json());
      if (report.policy !== policy) throw Error();
      await confirm(signal);
      return report;
    },
  });
  const report = result.data;
  const [reason, filter] = useState('');
  const rows = report?.rows.filter(row => !reason || row.reason === reason) ?? [];
  return <section className="employer-inquiry intake-report" aria-label="Intake rejection report">
    <div className="tools">
      <h3>Intake exceptions</h3>
      <button className="claim-button" aria-expanded={opened} onClick={() => show(!opened)}>
        {opened ? 'Close report' : 'Review rejected files'}
      </button>
    </div>
    {opened && (result.isFetching ? <p role="status">Checking receipt history…</p> :
      result.isError || !report ? <p role="alert">Unable to verify this report. Refresh the workspace and reopen it.</p> :
      <>
        <p>{report.organization} · {report.group} · {report.partner}</p>
        <strong>{report.rows.length} affected files · {report.rows.reduce((n,r) => n+r.claims.length,0)} assigned claims</strong>
        {!!report.withheld && <p role="status">Withheld pending Operations review · {report.withheld}. Check the assignment and original archive.</p>}
        {!!report.rows.length && <label>Filter by reason
          <select value={reason} onChange={e=>filter(e.target.value)}>
            <option value="">All reasons</option>
            <option value="DUPLICATE">Exact resend</option>
            <option value="REUSED_CONTROL">Control number reused</option>
          </select>
        </label>}
        {!!report.rows.length && !rows.length && <p>No files match this reason.</p>}
        {rows.map(row => <article key={row.receipt} className="inquiry-item">
          <div>
            <strong>{row.reason === 'DUPLICATE' ? 'Exact resend' : 'Control number reused'}</strong>
            <small>Received {new Date(row.received).toLocaleString()} · Interchange</small>
            <small>Receipt {row.receipt}</small>
            <small>Claim {row.claims.length===1 ? 'position' : 'positions'} {row.claims.join(', ')}</small>
            {row.response ? <>
              <strong>Test TA1 · {row.response.pickedUp?'Pickup verified':'Published · Pickup unverified'}</strong>
              <small>Control {row.response.control} · Published {new Date(row.response.published).toLocaleString()}</small>
              {row.response.pickedUp && <small>Test pickup {new Date(row.response.pickedUp).toLocaleString()}</small>}
            </> : <small>Acknowledgment unverified</small>}
            {row.resend ? <>
              <strong>New interchange control verified</strong>
              <small>Replacement receipt {row.resend.receipt} · {new Date(row.resend.received).toLocaleString()}</small>
              <p>Check intake on the new receipt. The original stays rejected.</p>
            </> : <p>{row.reason === 'DUPLICATE'
              ? 'Integration checks the original receipt and response before any retry. Avoid processing a second copy.'
              : 'Integration compares both envelopes and requests a new control number for the changed file.'}</p>}
          </div>
        </article>)}
        <button className="claim-button" onClick={() => void result.refetch()}>Refresh report</button>
      </>)}
  </section>;
}
