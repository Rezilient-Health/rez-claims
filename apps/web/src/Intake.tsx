import { MixedFollowup, FollowupHistory } from './MixedFollowup.js';
import { ReceiptEligibility, ReceiptHold } from './ReceiptEligibility.js';
import { PatientLinkEvidence } from './PatientLinkEvidence.js';
import { FileAnalysis, useReceivedFile } from './ReceiptExplorer.js';
import { IntakePreview, ReceiptHistory, needsVerification } from './IntakePreview.js';
import { IntakeExercise } from './IntakeExercise.js';
import { ControlComparison } from './ControlComparison.js';
import { useWorkspaceEvidence } from './commandAccess.js';
import { PatientHistoryLink } from './Patients.js';
import { label as reasonLabel, human, notes } from './ReviewReason.js';
import { money } from './demoModel.js';
import { useState, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { IntakeResponse, intakeRoute, mixedResponsePreview } from '@rez-claims/contracts';
import { Icon } from './Icon.js';

const filters = ['All receipts', 'Unique files', 'Duplicates', 'Control conflicts'] as const;

export function Intake({ canBrowse, exercise = false }: { canBrowse: boolean; exercise?: boolean }) {
  const { read } = useWorkspaceEvidence();
  const query = useQuery({
    queryKey: ['intake', 'receipts'],
    queryFn: async ({ signal }) => {
      const response = await read('/api/intake', { signal });
      if (!response.ok) throw new Error('Intake unavailable');
      return IntakeResponse.parse(await response.json()).receipts;
    },
    refetchInterval: 10000,
    retry: 1,
  });
  const [filter, setFilter] = useState<number>(0);
  const [params, setParams] = useSearchParams();
  const linked = params.get('receipt');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selected, select] = useState<Receipt>();
  const rows = (query.data ?? []).map((row) =>
    query.isError && row.controlExample ? { ...row, preview: 'UNVERIFIED' as const } : row,
  );
  useEffect(() => {
    if (!linked || !query.data) return;
    const match = query.data.find((r) => r.id === linked);
    if (match) {
      setSearch(match.id);
      select(match);
    }
    setParams(
      (current) => {
        current.delete('receipt');
        return current;
      },
      { replace: true },
    );
  }, [linked, query.data, setParams]);
  const current = rows.find((r) => r.id === selected?.id);
  const reference = current?.testControl?.conflictWith ?? current?.duplicateOf;
  const original = reference ? rows.find((r) => r.id === reference) : undefined;
  const conflicts = rows.filter((r) => r.testControl?.conflictWith).length;
  const duplicates = rows.filter((r) => r.duplicateOf).length;
  const counts = [rows.length, rows.length - duplicates - conflicts, duplicates, conflicts];
  const visible = rows.filter(
    (r) =>
      (filter === 0 || filter === (r.duplicateOf ? 2 : r.testControl?.conflictWith ? 3 : 1)) &&
      r.id.includes(search.trim().toLowerCase()),
  );
  const offset = Math.min(page, Math.max(0, Math.ceil(visible.length / 10) - 1)) * 10;
  function show(group: number, term = '') {
    setPage(0);
    setFilter(group);
    setSearch(term);
  }
  return (
    <section className="intake">
      <h2>File intake</h2>
      {current && (
        <FileDetail key={current.id} canBrowse={canBrowse} row={current} original={original}
          openOriginal={() => select(original)} dismiss={() => select(undefined)} />
      )}
      <p>Select a receipt to inspect its synthetic claims and available file details.</p>
      {query.isError && (
        <div role="alert" className="panel empty">
          {query.data ? 'Showing the last available receipts.' : 'Receipts are unavailable.'} Check
          the local database connection.{' '}
          <button className="link" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      )}
      {query.isPending && <p role="status">Loading receipts…</p>}
      {query.data && (
        <>
          <div className="cards">
            {filters.map((label, index) => (
              <button
                key={label}
                aria-pressed={filter === index}
                className={'card tone' + [1, 3, 0, 2][index]}
                onClick={() => show(index, search)}
              >
                <span className="tile">
                  <Icon name={index === 0 ? 'file' : index === 1 ? 'Reviewed' : 'history'} />
                </span>
                <span>
                  {label}
                  <b>{counts[index]}</b>
                </span>
              </button>
            ))}
          </div>
          {exercise && !query.isError &&
            rows.filter((row) => row.controlExample && (row.duplicateOf || row.testControl)).length < 4 &&
            <IntakeExercise refresh={() => void query.refetch()} />}
          {!query.isError && <ControlComparison rows={rows} open={select} />}
          <section className="panel">
            <div className="tools">
              <h2>
                {filters[filter]} <em>{visible.length}</em>
              </h2>
              <label>
                <Icon name="search" />
                <input
                  aria-label="Search receipt ID"
                  type="search"
                  value={search}
                  placeholder="Search receipt ID"
                  onChange={(e) => show(filter, e.target.value)}
                />
              </label>
              {(search || filter !== 0) && (
                <button className="link" onClick={() => show(0)}>
                  Reset
                </button>
              )}
            </div>
            {!rows.length ? (
              <div className="intake-empty">
                <span className="tile tone1">
                  <Icon name="file" />
                </span>
                <h3>No files received yet</h3>
                <p>Receipts appear here after the worker verifies each archived copy.</p>
              </div>
            ) : !visible.length ? (
              <p className="empty">
                No matching receipts.{' '}
                <button className="link" onClick={() => show(0)}>
                  Clear filters
                </button>
              </p>
            ) : (
              <>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Receipt ID</th>
                        <th>Received</th>
                        <th>Size</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.slice(offset, offset + 10).map((row) => (
                        <tr key={row.id} onClick={() => select(row)}>
                          <td>
                            <button
                              className="link receipt-id"
                              onClick={(e) => {
                                e.stopPropagation();
                                select(row);
                              }}
                            >
                              <code>{row.id}</code>
                            </button>
                          </td>
                          <td>
                            {new Date(row.receivedAt).toLocaleString('en-US', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td>{row.size.toLocaleString('en-US')} bytes</td>
                          <td>
                            <span className={'badge ' + (needsVerification(row) ? 'tone2' : row.duplicateOf ? 'tone0' : row.testControl?.conflictWith ? 'tone2' : 'tone3')}>
                              <i />
                              {needsVerification(row) ? 'Check evidence' : row.duplicateOf ? 'Duplicate' : row.testControl?.conflictWith ? 'Control reused' : 'Archived'}
                            </span>
                            {!needsVerification(row) && row.duplicateOf && (
                              <button
                                className="link original"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  show(0, row.duplicateOf!);
                                }}
                              >
                                View original
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <footer>
                  {offset + 1}–{Math.min(offset + 10, visible.length)} of {visible.length} receipts
                  <button
                    aria-label="Previous page"
                    disabled={!offset}
                    onClick={() => setPage(offset / 10 - 1)}
                  >
                    <Icon name="back" />
                  </button>
                  <button
                    aria-label="Next page"
                    disabled={offset + 10 >= visible.length}
                    onClick={() => setPage(offset / 10 + 1)}
                  >
                    <Icon name="next" />
                  </button>
                </footer>
              </>
            )}
          </section>
        </>
      )}
    </section>
  );
}

type Receipt = IntakeResponse['receipts'][number];

function MixedResponses({ status }: { status: Parameters<typeof mixedResponsePreview>[0] }) {
  const result = mixedResponsePreview(status);
  return (
    <section className="mixed-responses" aria-label="Response preview">
      <strong>Response preview</strong>
      <span>Nothing sent</span>
      <b>999</b><span>Transaction syntax passed</span>
      <b>277CA</b><span>{result.label}</span>
    </section>
  );
}

export function FileDetail({
  focusClaim,
  canBrowse,
  row,
  original,
  openOriginal,
  dismiss,
}: {
  canBrowse: boolean;
  focusClaim?: string;
  row: Receipt | Pick<Receipt, 'id'>;
  original?: Receipt | undefined;
  openOriginal?: () => void;
  dismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const control = 'testControl' in row ? row.testControl : undefined;
  const example = 'controlExample' in row && row.controlExample;
  const withheld = 'receivedAt' in row && needsVerification(row);
  const [raw, setRaw] = useState(false);
  const query = useReceivedFile(row.id, !control && !example && !withheld);
  const verified = control || example || withheld || query.isError ? undefined : query.data;
  const mixed = verified?.format === 'MIXED_837' ? verified : null;
  const file = verified?.format === 'MIXED_837' ? undefined : verified;
  const c = file?.claim;
  const patientId = file?.patientLinkProblems || file?.recordedClaimDiffers ? null : file?.claimsPatientId;
  const [patient, choosePatient] = useState('');
  const focused = mixed?.claims.find(item=>item.claimId===focusClaim);
  useEffect(()=>{
    if (!focused) return;
    const element = ref.current?.querySelector<HTMLDetailsElement>('details[data-focused]');
    if (element) {
      element.open=true;
      element.querySelector('summary')?.focus({preventScroll:true});
      element.querySelector('summary')?.scrollIntoView({block:'center'});
    }
  },[focused?.claimId]);
  const people = new Map(
    mixed?.claims.map((item) => [
      item.claimsPatientId,
      item.syntheticParties?.patient.name ?? item.claimsPatientId.slice(0, 8),
    ]),
  );
  return (
    <dialog ref={ref} className="received-file" aria-labelledby="file-heading" onCancel={dismiss}>
      <div className="popup-heading">
        <h2 id="file-heading">Received file</h2>
        <button type="button" className="claim-button" onClick={() => {
          ref.current?.close();
          dismiss();
        }}>Close</button>
      </div>
      <code>{row.id}</code>
      {'receivedAt' in row && (
        <p>
          {new Date(row.receivedAt).toLocaleString()} · {row.size} bytes
        </p>
      )}
      {!withheld && 'duplicateOf' in row && row.duplicateOf && (
        <p>Duplicate of {row.duplicateOf} · {example ? 'Identical test file. No second claim was created.' : 'Showing the original receipt.'}</p>
      )}
      {!withheld && control && (
        <section aria-label="Interchange check">
          <h3>{control.conflictWith ? 'Control number reused' : 'Original interchange registered'}</h3>
          {control.conflictWith ? (
            <>
              <p>Two different 837 files used the same control number for the same sender and receiver.</p>
              <dl>
                <div><dt>File comparison</dt><dd>Content differs</dd></div>
                <div><dt>Original receipt</dt><dd>{control.conflictWith}</dd></div>
                {original && <div><dt>Original received</dt><dd>{new Date(original.receivedAt).toLocaleString()} · {original.size} bytes</dd></div>}
              </dl>
              <p>Review the original with the intake team before requesting a corrected file. This test check stopped before claim creation. No response was sent.</p>
            </>
          ) : (
            <p>This receipt registered the control number for this sender and receiver. Claim details have not been mapped.</p>
          )}
        </section>
      )}
      {'receivedAt' in row && (
        <>
          <IntakePreview row={row} />
          <ReceiptHistory row={row} />
        </>
      )}
      {!withheld && original && openOriginal && <button className="receipt-original" onClick={openOriginal}>Open original receipt</button>}
      {!example && !control && query.isPending && <p role="status">Checking receipt…</p>}
      {!example && !control && (query.isError || file === null) && (
        <p>
          {query.isError
            ? 'Could not verify this file. File text is hidden.'
            : 'No linked synthetic claim yet. Transport-only receipts have no claim details.'}{' '}
          <button className="link" onClick={() => query.refetch()}>
            Retry
          </button>
        </p>
      )}
      {mixed && (
        <section className="indexed-claims" aria-label="Indexed claims">
          <h3>
            {mixed.claims.length} claims ·{' '}
            {money(mixed.claims.reduce((sum, c) => sum + c.billedCents, 0))} billed
          </h3>
          <p>
            Mixed synthetic 837 · Archived for review only. These claims have not entered pricing or
            payment.
          </p>
          <label className="receipt-patient">
            Claims for
            <select value={patient} onChange={(event) => choosePatient(event.target.value)}>
              <option value="">All patients ({people.size})</option>
              {[...people].map(([id, name]) => (
                <option key={id} value={id}>
                  {name} ({mixed.claims.filter((c) => c.claimsPatientId === id).length})
                </option>
              ))}
            </select>
          </label>
          {mixed.claims
            .filter((c) => !patient || c.claimsPatientId === patient)
            .map((claim) => (
              <details key={claim.segment} data-focused={focusClaim===claim.claimId || undefined}>
                <summary>
                  Claim {claim.claimReference} · {claim.type} · {money(claim.billedCents)}
                  {claim.syntheticParties && (
                    <span className="receipt-name">
                      {claim.syntheticParties.patient.name} · {claim.lines[0].serviceDate}
                    </span>
                  )}
                  <span className={'intake-result ' + claim.intake.status}>
                    {claim.intake.status === 'passed'
                      ? 'Intake passed'
                      : claim.intake.status === 'held'
                        ? 'Reviewer hold'
                        : 'Rejected at intake'}
                    {claim.intake.reasons.length > 0 &&
                      ' · ' + reasonLabel(claim.intake.reasons[0])}
                  </span>
                </summary>
                <p>
                  Transaction {claim.transaction} · Claim segment {claim.segment}
                </p>
                {'duplicateOf' in row && row.duplicateOf ? (
                  <p>Duplicate file · No new response. Review the original receipt.</p>
                ) : (
                  <>
                    <MixedResponses status={claim.intake.status} />
                    {claim.intake.status === 'held' && (
                      <section className="receipt-eligibility" aria-label="Wrong payer review">
                        <small>Benefits &amp; Claims · Before acceptance</small>
                        <strong>Check payer routing</strong>
                        <span>A 999 confirms syntax only. Check dated membership, dependents, group routing and feed freshness.</span>
                        <span>Request missing evidence. A coverage gap alone cannot establish a wrong payer.</span>
                        <button type="button" className="routing-gate" disabled>277CA rejection</button>
                        <small>Unavailable until Integration confirms the rejection policy with WakeMed and FinThrive. Hold payment and the 835.</small>
                      </section>
                    )}
                  </>
                )}
                {claim.specialistHold && <ReceiptHold review={claim.specialistHold} />}
                {claim.priorRequests && <FollowupHistory entries={claim.priorRequests} />}
                {claim.work && (claim.work.options.length > 0 || claim.work.requests.length > 0) && <MixedFollowup key={claim.work.fingerprint} work={claim.work} recipient={!!claim.eligibility} receipt={row.id} claim={claim.claimId} />}
                {claim.eligibility && <ReceiptEligibility assigned={!!claim.work} review={claim.eligibility} receipt={row.id} claim={claim.claimId} />}
                <FileAnalysis file={mixed} segment={claim.segment} />
                {claim.syntheticParties && (
                  <>
                    <h4>
                      Patient ·{' '}
                      {claim.syntheticParties.relationship === 'Self'
                        ? 'Subscriber'
                        : 'Dependent child'}
                    </h4>
                    <p>
                      {claim.syntheticParties.patient.name} · Born{' '}
                      {claim.syntheticParties.patient.birthDate} ·{' '}
                      {claim.syntheticParties.patient.sex}
                      <br />
                      {claim.syntheticParties.patient.address}
                    </p>
                    <h4>Coverage</h4>
                    <p>
                      Subscriber · {claim.syntheticParties.subscriber.name}
                      <br />
                      Subscriber ID · {claim.syntheticParties.subscriberId}
                      <br />
                      Group · {claim.syntheticParties.groupNumber}
                      <br />
                      Submitted payer · {claim.syntheticParties.payer} · Unverified
                    </p>
                  </>
                )}
                <dl className="receipt-ids">
                  <div>
                    <dt>Claims patient ID</dt>
                    <dd>{claim.claimsPatientId}</dd>
                  </div>
                  <div>
                    <dt>Claim ID</dt>
                    <dd>{claim.claimId}</dd>
                  </div>
                </dl>
                {canBrowse && <PatientHistoryLink onNavigate={dismiss} claimId={claim.claimId} />}
                {claim.intake.reasons.map((reason) => (
                  <p key={reason}>
                    <strong>{intakeRoute(reason).owner} · {reasonLabel(reason)}</strong>
                    <br />
                    {notes[reason]?.[1] ?? reasonLabel(reason)}{' '}
                    {notes[reason]?.[2] ?? 'Review the original claim.'}
                  </p>
                ))}
                {claim.intake.matchedSegment !== null && (
                  <p>Earlier match · Claim segment {claim.intake.matchedSegment} in this file</p>
                )}
                {claim.lines.map((line) => (
                  <div className="receipt-service" key={line.lineNo}>
                    <span>
                      <strong>
                        Line {line.lineNo} · {line.code}
                      </strong>{' '}
                      · {line.serviceDate} · {line.units} units · {money(line.billedCents)}
                    </span>
                    <FileAnalysis file={mixed} segment={claim.segment} line={line.lineNo} />
                  </div>
                ))}
              </details>
            ))}
        </section>
      )}
      {file && (
        <>
          <p>
            <strong>{file.format === '837' ? 'S3 exchange · 837' : 'Local run · JSON with 837'}</strong>{' '}
            · {file.scenario} · {human(file.state)} {file.reasons.map(reasonLabel).join(', ')}
          </p>
          {file.patientLinkProblems && <PatientLinkEvidence claim={file} receipt />}
          {file.recordedClaimDiffers && (
            <p role="alert">The stored claim differs from the original input. Review the differences with Operations before using the patient record.</p>
          )}
          {file.format === '837' && c && (
            <p>Member, payer and service details come from the generated companion record. The received 837 contains the envelope and claim totals.</p>
          )}
          <div className="file-options">
            {['Parsed claim', 'File text'].map((label, i) => (
              <button key={label} aria-pressed={raw === !!i} onClick={() => setRaw(!!i)}>
                {label}
              </button>
            ))}
            <FileAnalysis file={file} />
          </div>
          {raw ? (
            <>
              <p>
                Reconstructed from the synthetic fixture. Size and SHA-256 match the received file.
              </p>
              <pre>{file.text}</pre>
            </>
          ) : c ? (
            <>
              <h3>
                {c.type} · {money(c.billedCents)} billed
              </h3>
              <code>{c.claimReference}</code>
              <dl>
                {Object.entries({
                  'Claims patient ID': patientId,
                  'Claim ID': file.claimId,
                  Member: c.memberId,
                  'Submitted payer (fixture)': c.payerId,
                  'Billing NPI': c.billingNpi,
                  'Bill type': c.billType,
                  ISA13: c.source.interchange,
                  GS06: c.source.group,
                  ST02: c.source.transaction,
                }).map(
                  ([label, value]) =>
                    value && (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                )}
              </dl>
              {canBrowse && file.claimId && patientId && (
                <PatientHistoryLink onNavigate={dismiss} claimId={file.claimId} />
              )}
              <h3>Service lines</h3>
              {c.lines.map((l) => (
                <div className="receipt-service" key={l.lineNo}>
                  <span>
                    <strong>
                      {l.lineNo}. {l.code} {l.modifiers.join(' ')}
                    </strong>{' '}
                    · {l.serviceDate} · {l.units} units · {money(l.billedCents)}
                    {l.revenueCode && ' · Revenue ' + l.revenueCode}
                  </span>
                  <FileAnalysis file={file} line={l.lineNo} />
                </div>
              ))}
            </>
          ) : (
            <p>Unable to parse this claim. Select File text to inspect the received format.</p>
          )}
        </>
      )}
    </dialog>
  );
}
