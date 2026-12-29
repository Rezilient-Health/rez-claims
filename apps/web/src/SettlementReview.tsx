import { BankLookup } from './BankLookup.js';
import { traceBlocked } from './ReservationGroups.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  paymentRecordsAgree,
  postedReferences,
  matchSettlements,
  paymentRegister,
  settlementHeader,
  type LocalCommand,
  type LocalRuns,
  type CaseRow,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';

export function SettlementReview({
  batch,
  rows,
  send,
  disabled,
  ledgerBlocked,
  stale: unavailable,
  conflicts,
}: {
  batch: LocalRuns[number];
  rows: CaseRow[];
  send: (cmd: LocalCommand) => void;
  disabled: boolean;
  ledgerBlocked: boolean;
  stale: boolean;
  conflicts: ReadonlyMap<string, string>;
}) {
  const [reference, search] = useState('');
  const [csv, set] = useState('');
  const report = paymentRegister(batch);
  const overview = new Map(
    rows.filter((row) => row.batch === batch.id).map((row) => [row.id, row]),
  );
  const payments = report.rows.map((row) => {
    const claim = batch.claims.find((c) => c.id === row.trace);
    const instruction = claim?.bankDispatch;
    const summary = overview.get(row.trace);
    const approvalHold =
      claim?.approvalAuditIssue ||
      summary?.approvalAuditIssue ||
      summary?.reservationIssue ||
      traceBlocked(batch, row.trace);
    const stale =
      unavailable ||
      !claim ||
      !summary ||
      !paymentRecordsAgree(batch.id, claim, summary) ||
      summary.amount !== row.approvedCents;
    const hold = approvalHold
      ? 'Check approval audit'
      : stale
        ? 'Refresh payment records'
        : conflicts.has(row.trace)
          ? 'Shared bank reference'
          : claim.bankIssue || summary.bankIssue
            ? 'Check bank history'
            : claim.acknowledgmentIssue ||
                summary.acknowledgmentIssue ||
                claim.referenceIssues?.length ||
                summary.referenceIssues?.length
              ? 'Check claim evidence'
              : ledgerBlocked ? 'Check run ledger' : null;
    return {
      ...row,
      hold,
      bankIssue: !!hold,
      expectedReference: instruction?.state === 'ACCEPTED' ? instruction.reference : undefined,
    };
  });
  const due = payments.filter((r) => r.payment === 'INITIATED');
  const held = new Map(payments.filter((r) => r.hold).map((r) => [r.trace, r.hold]));
  const ready = payments.filter(
    (r) =>
      r.payment === 'SETTLED' &&
      r.remittance === 'ACKNOWLEDGED' &&
      !r.issues &&
      !r.hold &&
      !overview.get(r.trace)?.responseIssue,
  );
  const exceptions = payments.filter((r) => r.issues || r.hold);
  const example = () =>
    [
      settlementHeader,
      ...due.map((r) =>
        [r.trace, r.expectedReference ?? crypto.randomUUID(), r.approvedCents].join(','),
      ),
    ].join('\n');
  let error = '',
    matches: ReturnType<typeof matchSettlements> = [];
  try {
    if (csv) matches = matchSettlements(csv, payments, rows.flatMap(postedReferences), rows);
  } catch (e) {
    error = e instanceof Error ? e.message : 'Invalid statement';
  }
  return (
    <section className="panel">
      <div className="tools">
        <h2>Settlement review</h2>
        <strong>
          {held.size || ledgerBlocked
            ? 'Payment totals paused'
            : money(report.unmatched) + ' settled and unreconciled'}
        </strong>
      </div>
      <div className="settlement-counts">
        <span><b>{due.length}</b> Awaiting bank confirmation</span>
        <span><b>{ready.length}</b> Ready to reconcile</span>
        <span data-attention={exceptions.length > 0}><b>{exceptions.length}</b> Exceptions</span>
      </div>
      {exceptions.map((r) => (
        <Link
          key={r.trace}
          className="op-line"
          to={'/runs?batch=' + batch.id + '&claim=' + r.trace}
        >
          {r.scenario} · {r.hold || r.issues}
          <strong>Review evidence ›</strong>
        </Link>
      ))}
      {!batch.s3Demo && (<>
          {ready.map((r) => (
            <div className="op-line" key={r.trace}>
              <strong>
                {r.scenario} · {money(r.approvedCents)}
              </strong>
              <span>Bank confirmed · 835 acknowledged</span>
              <button
                className="run-button"
                disabled={disabled || traceBlocked(batch, r.trace)}
                onClick={() =>
                  send({
                    action: 'reconcile',
                    id: r.trace,
                    version: batch.claims.find((c) => c.id === r.trace)!.version,
                  })
                }
              >
                Reconcile payment
              </button>
            </div>
          ))}
      </>)}
      <BankLookup
        conflicts={conflicts}
        batch={batch}
        stale={unavailable}
        rows={rows}
        query={reference}
        search={search}
      />
      {Array.from(new Set(payments.map((r) => conflicts.get(r.trace)))).map(
        (ref) =>
          ref && (
            <button
              key={ref}
              className="claim-button"
              onClick={() => {
                search(ref);
                document.getElementById('posted-reference')?.focus();
              }}
            >
              Compare claims using {ref.slice(0, 8)}
            </button>
          ),
      )}
      {batch.s3Demo ? (
        <p>Use the S3 rehearsal controls for this run.</p>
      ) : (
        <>
          <div className="tools finance-import">
            <button
              className="claim-button"
              disabled={!due.length || disabled}
              onClick={() => set(example())}
            >
              Generate sample statement
            </button>
            <label>
              Import synthetic settlement CSV
              <input
                type="file"
                accept=".csv"
                disabled={disabled}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    set(file.size > 131072 ? 'oversize' : (await file.text()) || 'empty');
                  } catch {
                    set('unreadable');
                  }
                }}
              />
            </label>
            {csv && (
              <button className="claim-button" onClick={() => set('')}>
                Clear statement
              </button>
            )}
          </div>
          <p>
            Use the header <code>{settlementHeader}</code>. Review each match before recording a
            simulated settlement. Importing a file makes no ledger changes.
          </p>
          {error && <p role="alert">{error}</p>}
          {matches.map((r) => {
            const c = batch.claims.find((claim) => claim.id === r.trace);
            return (
              <div className="op-line" key={r.row}>
                <span>
                  Row {r.row} · {r.trace.slice(0, 8)} · {money(r.amountCents)}{' '}
                  {r.expected !== undefined && r.expected !== r.amountCents
                    ? ' · Expected ' + money(r.expected)
                    : ''}
                  <small> · Bank {r.bankReference.slice(0, 8)}</small>
                </span>
                <b>
                  {r.status === 'Check bank history' && held.has(r.trace)
                    ? held.get(r.trace)
                    : r.status}
                </b>
                {r.status === 'Claim trace used as bank reference' && (
                  <span>Use the bank statement reference and import the corrected row.</span>
                )}
                {r.status === 'Check bank history' && (
                  <span>
                    {held.get(r.trace) === 'Check run ledger'
                      ? 'Verify the run ledger in Payment batches before recording settlement.'
                      : held.get(r.trace) === 'Refresh payment records'
                        ? 'The run and Operations overview disagree. Refresh before posting.'
                        : held.get(r.trace) === 'Check claim evidence'
                          ? 'Review the claim evidence before posting.'
                          : held.get(r.trace) === 'Check approval audit'
                            ? 'Verify the approval and independent Finance reservation before posting.'
                            : 'Finance must verify the bank events and audit trail before posting.'}
                  </span>
                )}
                {r.status === 'Conflicting settlement' && (
                  <span>
                    This claim already has a different settlement. Compare the original bank
                    reference with this statement before taking further action.
                  </span>
                )}
                {r.status === 'Payment returned' && (
                  <span>
                    The bank returned this payment. Keep the original settlement and review the
                    return with Finance.
                  </span>
                )}
                {r.status === 'Authorization on hold' && (
                  <span>Finance must verify the missing authorization before settlement.</span>
                )}
                {(r.status === 'Reference in use' || r.status === 'Authorization on hold') && (
                  <span>
                    <button
                      className="claim-button"
                      onClick={() => {
                        search(r.bankReference);
                        document.getElementById('posted-reference')?.focus();
                      }}
                    >
                      {r.status === 'Authorization on hold'
                        ? 'Inspect bank hold'
                        : 'Inspect prior posting'}
                    </button>
                  </span>
                )}
                {r.status === 'Repeated reference' && (
                  <span>
                    Check the duplicate rows against the original statement before importing again.
                  </span>
                )}
                {c?.acknowledgmentIssue && (
                  <span>Settlement paused · Check intake acknowledgments</span>
                )}
                {!!c?.referenceIssues?.length && (
                  <span>
                    Settlement paused ·{' '}
                    {c.referenceIssues.includes('PATIENT_LINK_MISMATCH')
                      ? 'Check patient link'
                      : c.referenceIssues.includes('SUBMISSION_MISMATCH') ? 'Check original 837'
                      : c.referenceIssues.includes('DUPLICATE_EVIDENCE_MISMATCH')
                        ? 'Check duplicate evidence'
                        : 'Verify reference data'}
                  </span>
                )}
                {c &&
                  !c.bankIssue &&
                  !c.acknowledgmentIssue &&
                  !c.referenceIssues?.length &&
                  r.status === 'Matched' && (
                    <button
                      className="run-button"
                      disabled={disabled || traceBlocked(batch, c.id)}
                      onClick={() => {
                        if (
                          confirm(
                            'Record ' +
                              money(r.amountCents) +
                              ' as settled on this synthetic claim?',
                          )
                        )
                          send({
                            action: 'settle',
                            id: r.trace,
                            version: c.version,
                            bankReference: r.bankReference,
                            confirmedCents: r.amountCents,
                          });
                      }}
                    >
                      Record settlement
                    </button>
                  )}
              </div>
            );
          })}
          {due
            .filter((r) => csv && !error && !matches.some((m) => m.trace === r.trace))
            .map((r) => (
              <div className="op-line" key={r.trace}>
                Missing from statement · {r.trace.slice(0, 8)} · {money(r.approvedCents)}
                <span>
                  Keep funds reserved. Ask Finance to verify the bank confirmation before settling.
                </span>
              </div>
            ))}
        </>
      )}
    </section>
  );
}
