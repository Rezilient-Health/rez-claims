import { approvalRoute, issueName, referralStatus } from './claimTasks.js';
import { ApprovalRecovery, handoffOnly, HandoffEvidence } from './ApprovalRecovery.js';
import { CommandAlert } from './CommandAlert.js';
import { planReasons, matchesTimeline } from '@rez-claims/contracts';
import { writtenSummary, absenceSummary, planPrefix, planSummary, supportSummary, supportStatus } from '@rez-claims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { CsvDownload } from './CsvDownload.js';
import { reviewAuditCsv, localPaymentAuditCsv, mayExportPaymentAudit } from '@rez-claims/contracts';
import { PaymentAuditExport } from './PaymentAuditExport.js';
import { paymentHold } from './paymentHold.js';
import { eventRole } from './demoRoles.js';
import { demoClinician, isDemoReferenceAction } from '@rez-claims/contracts';
import { ReferenceComparison } from './DemoResolution.js';
import { Drawer } from '@mui/material';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Claim, LocalRuns, Operator } from '@rez-claims/contracts';
import { money, stageLabel, returnReference, trace } from './demoModel.js';
import { human } from './ReviewReason.js';
import { InvestigationHistory } from './InvestigationHistory.js';
import { ProposalSummary } from './LineProposal.js';
import { checkLabels } from './RemittanceReply.js';
import { PaymentSetupAudit } from './PaymentIntegrations.js';
import './claimAudit.css';

type Batch = LocalRuns[number];
type Source =
  | { demo: Claim; initialRun?: number }
  | { local: Batch['claims'][number]; batch: Batch; role?: Operator; paymentIntegrations?: boolean; reviewHold?: () => void };
type Entry = {
  at: string;
  title: string;
  actor: string;
  run?: number;
  revision?: number;
  detail?: ReactNode;
  evidence?: ReactNode;
};

function demoEntries(c: Claim): Entry[] {
  let run = 1;
  const entries: Entry[] = [
    { at: c.received, title: '837 received', actor: 'Demo · FinThrive', run },
  ];
  for (const e of c.history) {
    const step = e.transition;
    if (e.action === 'Restart demo' || e.action === 'Resubmit correction') run++;
    const state =
      step &&
      (step.before === step.after
        ? step.previousStatus === step.status
          ? stageLabel(step.after)
          : step.previousStatus + ' → ' + step.status
        : stageLabel(step.before) + ' → ' + stageLabel(step.after));
    entries.push({
      at: e.at,
      revision: e.revision,
      run: step?.run ?? run,
      title: e.action,
      actor: 'Demo · ' + eventRole(e),
      evidence: e.snapshot ? (
        <details>
          <summary>
            Evidence at {e.snapshot.requestRevision === e.revision ? 'request' : 'decision'}
          </summary>
          <small>
            Demo · Request revision {e.snapshot.requestRevision} · Run {e.snapshot.run}
          </small>
          <ReferenceComparison
            input={e.snapshot}
            response={e.snapshot.response}
            clinician={e.snapshot.version === 2 ? demoClinician(c) : undefined}
          />
        </details>
      ) : isDemoReferenceAction(e.action) ? (
        <small>Evidence was not saved for this earlier action.</small>
      ) : null,
      detail: (
        <>
          {state && <span>{state}</span>}
          {e.payout && (
            <span>
              {e.payout.employer} → {e.payout.payee} · {money(e.payout.amount)} · {e.payout.trace} ·
              Administered by {e.payout.administrator}
            </span>
          )}
          {e.action === 'Resolve bank return' && (
            <span>
              {returnReference(c, run)} · {trace(c, run)} · Full return matched · Net paid $0.00 ·
              Original 835 retained
            </span>
          )}
          {step &&
            (paymentHold({ status: step.status, stage: step.after }) ||
              (step.after !== 'receipt' &&
                paymentHold({ status: step.previousStatus, stage: step.before })) ||
              step.after === 'held' ||
              step.before === 'held' ||
              e.action === 'Reopen' ||
              e.action === 'Escalate') && <span>{step.reason}</span>}
          {e.replyDelivery && <span>835 delivery · {e.replyDelivery}</span>}
        </>
      ),
    });
  }
  return entries;
}

function localEntries(c: Batch['claims'][number], s3: boolean): Entry[] {
  const remit = c.documents.find((doc) => doc.kind === '835');
  const entries: Entry[] = c.events.map((e) => {
    if (['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'].includes(e.action)) {
      const [kind, result] = e.action.split('_');
      const disputed =
        c.responseIssue ||
        !remit?.sent ||
        remit.response !== e.action ||
        !remit.sha256 ||
        remit.summary?.trace !== c.id ||
        (e.actor === 'synthetic exchange' && !e.evidence_ref);
      return {
        at: e.at,
        revision: e.revision,
        title: '835 response · ' + kind + (result === 'ACCEPTED' ? ' accepted' : ' rejected'),
        actor:
          e.actor === 'synthetic exchange'
            ? 'Simulated file exchange'
            : s3
              ? 'S3 demo'
              : 'Simulated gateway',
        detail: disputed ? (
          <span>
            Response evidence needs verification. Check the original 835 and reply before
            reconciliation.
          </span>
        ) : (
          <span>
            {result === 'ACCEPTED'
              ? 'The reply confirms file acceptance. Check bank settlement separately.'
              : 'The reply rejected the remittance. Review the original 835 before any correction.'}
          </span>
        ),
        evidence: !disputed && remit && (
          <details>
            <summary>835 and reply evidence</summary>
            {e.evidence_ref && <span>Reply receipt · {e.evidence_ref}</span>}
            <span>835 document · {remit.id}</span>
            <span>Claim trace · {c.id}</span>
            <span>835 SHA-256 · {remit.sha256}</span>
            {remit.sentAt && (
              <span>
                Published · <Stamp at={remit.sentAt} />
              </span>
            )}
            {remit.respondedAt && (
              <span>
                Response recorded · <Stamp at={remit.respondedAt} />
              </span>
            )}
          </details>
        ),
      };
    }
    return {
      at: e.at,
      revision: e.revision,
      title: human(e.action),
      actor: human(e.actor),
      detail: (
        <>
          {e.amount !== null && <span>{money(e.amount)}</span>}
          {e.resolution && <span>{human(e.resolution)}</span>}
        </>
      ),
      evidence: (e.actor_id || e.bank_reference || e.evidence_ref) && (
        <details>
          <summary>References</summary>
          {e.actor_id && <span>Actor · {e.actor_id}</span>}
          {e.bank_reference && <span>Bank confirmation · {e.bank_reference}</span>}
          {e.evidence_ref && <span>Evidence · {e.evidence_ref}</span>}
        </details>
      ),
    };
  });
  const receipt = c.receiptEvidence;
  if (receipt?.record) {
    const duplicate = receipt.action === 'DUPLICATE_RECEIVED';
    entries.unshift({
      at: receipt.record.at,
      revision: 0,
      title: duplicate ? 'Duplicate file received' : 'Claim file archived',
      actor: 'System',
      detail: <span>{duplicate
        ? 'This receipt is linked to an earlier copy of the file.'
        : 'The inbound file was saved for claim processing.'}</span>,
      evidence: (
        <details>
          <summary>Receipt evidence</summary>
          <span>Receipt · {c.receipt}</span>
          <span>Archive event · {receipt.record.id}</span>
          <span>Recorded · {receipt.record.at}</span>
          <span>File SHA-256 · {receipt.digest}</span>
        </details>
      ),
    });
  }
  const dispatch = c.bankDispatch;
  if (dispatch) {
    entries.push({
      at: dispatch.authorizedAt,
      title: c.bankIssue ? 'Bank instruction needs verification' : 'Bank instruction authorized',
      actor: c.bankIssue ? 'Verify authorization' : 'Finance',
      detail: (
        <span>
          {c.bankIssue
            ? c.approvalAuditIssue
              ? 'Verify approval and reservation'
              : 'Verify bank history'
            : dispatch.state === 'PENDING'
              ? 'Confirmation pending'
              : 'Authorization recorded'}
        </span>
      ),
    });
    if (!c.bankIssue && dispatch.state === 'REJECTED' && dispatch.rejectedAt) {
      entries.push({
        at: dispatch.rejectedAt,
        title: 'Bank rejection recorded',
        actor: 'Finance',
        detail: <span>Funds remain reserved · No 835 issued</span>,
        evidence: <span>Bank reference · {dispatch.reference}</span>,
      });
    }
  }
  for (const item of c.investigationSteps ?? []) {
    entries.push({
      at: item.at, revision: item.revision, actor: human(item.team),
      title: item.step === 'REVIEWED' ? 'Investigation evidence confirmed' : 'AI suggestion declined',
      detail: <span>{item.step === 'DECLINED' ? 'Declined suggestion · ' : ''}{item.summary}</span>,
      evidence: <details>
        <summary>Reviewed evidence</summary>
        <span>Review · {item.review_id}</span>
        <span>{item.employee_id ? 'Employee · ' + item.employee_id : 'Simulated role'}</span>
        <span>837 SHA-256 · {item.evidence.source}</span>
        <span>Eligibility roster · {item.evidence.roster}</span>
        <span>Fee schedule · {item.evidence.schedule}</span>
      </details>,
    });
  }
  let escalated = false;
  for (const u of c.updates) {
    const team = human(u.owner);
    const title = u.support_record ? 'Supporting evidence · ' + supportStatus[u.support_record.step] : u.roster_record ? (u.roster_record.step === 'CHECKED'
      ? 'Benefits confirmed roster review' : u.roster_record.method ? 'Provider roster received' : 'Simulated roster received') : u.note.startsWith(planPrefix) ? 'Plan evidence · ' + team :
      u.action === 'RETURN'
        ? 'Resolved and returned to review'
        : u.action === 'ASSIGN'
          ? (escalated ? 'Transferred to ' : 'Assigned to ') + team
          : u.action === 'ESCALATE'
            ? 'Escalated to ' + team
            : 'Note for ' + team;
    if (u.action === 'ESCALATE') escalated = true;
    if (u.action === 'RETURN') escalated = false;
    entries.push({
      at: u.at,
      revision: u.revision,
      title,
      actor: u.acting_role ? human(u.acting_role) : 'Role unavailable',
      detail: <span>{u.note}</span>,
      evidence: (
        <>
          {u.support_record && <div>
            <p>{supportSummary(u.support_record)}</p>
            <small>Request · {u.support_record.request}</small>
            <p>Confirmation · {u.support_record.event}</p>
          </div>}
          {u.plan_record?.written && <p>{writtenSummary(u.plan_record.written)}</p>}
          {u.plan_record?.absence && <p>{absenceSummary(u.plan_record.absence)}</p>}
          {u.plan_record?.reason && <p>{u.plan_record.clarification?.text ?? planReasons[u.plan_record.reason]}</p>}
          {u.plan_record?.ruleId && <p>Linked plan revision · {u.plan_record.ruleId}</p>}
          {u.plan_record?.reference && <p>{planSummary(u.plan_record.reference)}</p>}
          {u.roster_record && <div>
            <strong>{u.roster_record.version} · Line {u.roster_record.line}</strong>
            <p>{u.roster_record.method === 'CSV' ? 'Provider CSV · ' : u.roster_record.method ? 'Manual entry · ' : ''}Service date · {u.roster_record.date}</p>
            {u.roster_record.periods.map(p => <p key={p.start+p.end}>{p.start} – {p.end}</p>)}
            <small>{u.roster_record.instruction} · {u.roster_record.event}</small>
          </div>}
          {u.action === 'RETURN' && (u.confirmation ? (
            <div className="confirmed-review">
              <strong>Review confirmed</strong>
              <p>{u.confirmation.statement}</p>
              <small>{u.confirmation.event.employee_id
                ? 'Employee · ' + u.confirmation.event.employee_id
                : 'Simulation · No individual identity'}</small>
              <details><summary>Confirmation record</summary>
                Event {u.confirmation.event_id} · Revision {u.revision} · {u.at}
              </details>
            </div>
          ) : <p>Review confirmation not recorded.</p>)}
          <InvestigationHistory entry={u} />
          {u.proposal && <ProposalSummary proposal={u.proposal} />}
          <details>
            <summary>Actor reference</summary>
            {u.actor_id}
          </details>
        </>
      ),
    });
  }
  for (const review of c.serviceReviews ?? []) {
    entries.push({
      at: review.at,
      revision: review.revision,
      title: '835 service correction needed',
      actor: 'Operations',
      detail: <span>{review.current ? 'Correction pending' : 'Historical review'} · No payment or delivery action</span>,
      evidence: (
        <details>
          <summary>Reviewed services</summary>
          {review.findings.map(line => (
            <span key={line.position}>Line {line.position} · {line.checks.map(k => checkLabels[k]).join(' · ')}</span>
          ))}
          <span>835 document · {review.documentId}</span>
          <span>Audit event · {review.eventId}</span>
        </details>
      ),
    });
  }
  for (const d of c.documents) {
    const add = (at: string | undefined | null, action: string) => {
      if (at)
        entries.push({
          at,
          actor: 'Exchange',
          title: d.kind + ' · ' + action,
          evidence: (
            <details>
              <summary>Document reference</summary>
              {d.id}
              {d.sha256 && <span>SHA-256 · {d.sha256}</span>}
            </details>
          ),
        });
    };
    add(d.sentAt, 'Published');
    add(d.failedAt, 'Delivery failed');
    if (d.kind !== '835' || !c.events.some((event) => event.action === d.response))
      add(d.respondedAt, d.response ? human(d.response) : 'Response received');
  }
  return entries.sort(
    (a, b) =>
      Date.parse(a.at) - Date.parse(b.at) || (a.revision ?? Infinity) - (b.revision ?? Infinity),
  );
}

function Stamp({ at }: { at: string }) {
  return (
    <time dateTime={at} title={at}>
      {at.length === 10 ? at : new Date(at).toLocaleString()}
    </time>
  );
}

function Timeline(props: Source) {
  const [selected, choose] = useState(
    'demo' in props && props.initialRun ? String(props.initialRun) : '',
  );
  const [search, type] = useState('');
  const [oldest, sort] = useState(false);
  const demo = 'demo' in props;
  const entries = demo ? demoEntries(props.demo) : localEntries(props.local, props.batch.s3Demo);
  const shown = entries.filter(
    (e) =>
      (!selected || String(e.run) === selected) &&
      (e.title + ' ' + e.actor).toLowerCase().includes(search.trim().toLowerCase()),
  );
  if (!oldest) shown.reverse();
  return (
    <>
      {demo ? (
        <p>{props.demo.id} · Demo actions are simulated. Individual identities are unavailable.</p>
      ) : (
        <>
          {!props.local.receiptEvidence?.record && (
            <p role="alert">Receipt history needs verification. Ask Operations to check the original file and archive event before exporting claim history.</p>
          )}
          {props.local.serviceReviewIssue && <p role="alert">835 service review history could not be verified.</p>}
          {props.local.exchangeReferrals?.map(r => <p key={r.audit}>
            {issueName[r.issue]} · {referralStatus[r.stage]} · Revision {r.version} · {new Date(r.at).toLocaleString()}
            {r.reference && ' · '+r.reference}
            {r.priorClaim && ' · Original claim '+r.priorClaim.slice(0,8).toUpperCase()}
          </p>)}
          {props.local.auditReferredAt && <p>Finance flagged approval records for Operations · {new Date(props.local.auditReferredAt).toLocaleString()}</p>}
          {props.local.approvalAuditIssue && (handoffOnly(props.local)
            ? <HandoffEvidence claim={props.local} /> : <ApprovalAuditHold role={props.role} />)}
          {props.local.approvalAuditIssue && (!handoffOnly(props.local) || props.local.auditReferredAt) && props.reviewHold &&
            <button type="button" className="claim-button primary" onClick={props.reviewHold}>
              Open guided review
            </button>}
          <dl className="trail-identifiers">
            <dt>Claim</dt>
            <dd>{props.local.id}</dd>
            <dt>Receipt</dt>
            <dd>{props.local.receipt}</dd>
          </dl>
          {props.role && ['admin', 'observer', 'sandbox'].includes(props.role) && (
            <>
              <ReviewExport batch={props.batch} id={props.local.id} />
              {!props.batch.s3Demo && props.local.receiptEvidence?.record && props.local.events.length>0 &&
                <TimelineDownload key={[props.local.id,props.local.receiptEvidence.record.id,props.local.receiptEvidence.record.at,props.local.receiptEvidence.digest,props.local.version,props.local.events.length,props.local.updates.length,props.local.investigationSteps?.length,props.local.serviceReviews?.length].join('/')} batch={props.batch.id} claim={props.local}/>}
            </>
          )}
          {props.batch.replayOf && (
            <Link
              className="claim-button"
              to={'/operations?tab=Claims&claim=' + props.batch.replayOf}
            >
              View the exception that started this run
            </Link>
          )}
          {props.role && ['admin', 'observer', 'sandbox'].includes(props.role) && (
            <Link className="claim-button" to={'/operations?tab=Audit&claim=' + props.local.id}>
              View signed and service audit records
            </Link>
          )}
        </>
      )}
      <div className="trail-controls">
        <input
          type="search"
          aria-label="Search claim audit trail"
          placeholder="Search action or role"
          value={search}
          onChange={(e) => type(e.target.value)}
        />
        {demo && props.demo.run > 1 && (
          <select aria-label="Audit run" value={selected} onChange={(e) => choose(e.target.value)}>
            <option value="">All runs</option>
            {Array.from({ length: props.demo.run }, (_, i) => (
              <option key={i} value={i + 1}>
                Run {i + 1}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Audit order"
          value={oldest ? 'old' : 'new'}
          onChange={(e) => sort(e.target.value === 'old')}
        >
          <option value="new">Newest first</option>
          <option value="old">Oldest first</option>
        </select>
        <span>
          {shown.length} recorded {shown.length === 1 ? 'step' : 'steps'}
        </span>
      </div>
      {demo && (
        <PaymentAuditExport
          key={props.demo.id + ':' + selected + ':' + props.demo.history.length}
          claim={props.demo}
          run={props.demo.run === 1 ? 1 : Number(selected)}
        />
      )}
      {!demo && mayExportPaymentAudit(props.role) && props.local.claim === 'APPROVED' && (
        <LocalPaymentExport key={props.local.id} batch={props.batch} id={props.local.id} />
      )}
      {!shown.length && <p>No actions match this view.</p>}
      <ol>
        {shown.map((e, i) => (
          <li key={[e.at, e.revision, e.title, i].join('-')}>
            <div>
              <b>{e.title}</b>
              <Stamp at={e.at} />
            </div>
            <small>
              {e.run && 'Run ' + e.run + ' · '}
              {e.actor}
              {e.revision != null && ' · Revision ' + e.revision}
            </small>
            {e.detail}
            {e.evidence}
          </li>
        ))}
      </ol>
    </>
  );
}

function TimelineDownload({batch,claim}:{batch:string;claim:Batch['claims'][number]}) {
  const client=useQueryClient();
  const [checked,setChecked]=useState(false);
  const [message,notify]=useState('');
  const updates=claim.updates.length;
  const investigations=claim.investigationSteps?.length??0;
  const [full,setFull]=useState(updates+investigations===0);
  const [digest, setDigest] = useState<string | null>(null);
  const lifecycle=full?{events:claim.events.length,serviceReviews:claim.serviceReviews?.length??0}:undefined;
  return <details className="review-timeline" onToggle={e=>{if(!e.currentTarget.open)setChecked(false)}}>
    <summary>Export claim history</summary>
    {updates+investigations>0 && <select aria-label="History to export" value={full?'claim':'review'}
      onChange={e=>{setChecked(false);setDigest(null);notify('');setFull(e.target.value==='claim')}}>
      <option value="review">Review only</option>
      <option value="claim">Claim history</option>
    </select>}
    <p>{full?'Includes receipt, decisions and recorded payment and remittance events.':'Includes team changes and recorded decisions.'} Verified employee IDs are included. Notes and bank details are excluded.</p>
    <label><input type="checkbox" checked={checked} onChange={e=>{setChecked(e.target.checked);setDigest(null);notify('')}}/>
      <span>I confirm this internal export for the selected claim.</span></label>
    <CsvDownload key={[full,checked].join("/")} validate={async (text, headers, blob) => {
      if (!matchesTimeline(text, claim, full)) return false;
      const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
      return hash === headers.get('X-Report-Version');
    }} path="/api/review-history.csv" filename={(full?'claim-history-':'review-history-')+claim.id+'.csv'}
      label={full?"Download claim history":"Download review history"} className="claim-button"
      confirmation={{checked,body:JSON.stringify({action:'EXPORT_REVIEW_HISTORY',confirmed:checked,batch,claim:claim.id,version:claim.version,updates,investigations,lifecycle}),
        onComplete:headers=>{setChecked(false);setDigest(headers.get('X-Report-Version'));notify(full?'Claim history download started.':'Review history download started.')}}}
      notify={notify} refresh={()=>{setChecked(false);void client.invalidateQueries({queryKey:['local-runs']})}}/>
    {message&&<p role="status">{message}</p>}
    {digest && (
      <div className="export-receipt" aria-label="Export verification">
        <strong>{full ? 'Claim history' : 'Review only'} · Revision {claim.version}</strong>
        <p>{updates + investigations + (full ? 1 + claim.events.length + (claim.serviceReviews?.length ?? 0) : 0)} records · Header excluded</p>
        <span>File SHA-256</span>
        <code>{digest}</code>
      </div>
    )}
  </details>
}

function ReviewExport({ batch, id }: { batch: Batch; id: string }) {
  const client = useQueryClient();
  const [message, notify] = useState('');
  const [all, setAll] = useState(false);
  const csv = reviewAuditCsv(batch, all ? 'run' : id);
  if (!csv) return null;
  return (
    <section aria-label="Review audit export">
      <div className="review-report">
        <select aria-label="Review confirmation report scope" value={all ? 'run' : 'claim'}
          onChange={e => { setAll(e.target.value === 'run'); notify(''); }}>
          <option value="claim">This claim</option>
          <option value="run">All claims in this run</option>
        </select>
        <CsvDownload key={csv} path={'/api/review-audit.csv?batch=' + batch.id +
          (all ? '&scope=run' : '&claim=' + id)}
        expected={csv} filename={'synthetic-review-audit-' + (all ? batch.id : id) + '.csv'}
        className="claim-button" label="Export review confirmations" notify={notify}
        refresh={() => void client.invalidateQueries({ queryKey: ['local-runs'] })} />
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}

function LocalPaymentExport({ batch, id }: { batch: Batch; id: string }) {
  const client = useQueryClient();
  const [message, notify] = useState('');
  const csv = localPaymentAuditCsv(batch, id);
  return (
    <section aria-label="Payment audit export">
      {csv ? (
        <>
          <p>
            Payment events for this claim, including recorded roles and the 835 status. Amounts are
            in cents.
          </p>
          <CsvDownload
            key={csv}
            path={'/api/payment-audit.csv?batch=' + batch.id + '&claim=' + id}
            expected={csv}
            filename={'synthetic-payment-audit-' + id + '.csv'}
            className="claim-button"
            label="Export payment audit"
            notify={notify}
            refresh={() => {
              void client.invalidateQueries({ queryKey: ['local-runs'] });
              void client.invalidateQueries({ queryKey: ['operations'] });
            }}
          />
          {message && <p role="alert">{message}</p>}
        </>
      ) : (
        <p>Export requires a verified settlement and a published 835.</p>
      )}
    </section>
  );
}

export function ApprovalAuditHold({ role }: { role?: Operator | undefined }) {
  const signed = role && ['admin', 'observer', 'sandbox'].includes(role);
  return (
    <aside role="alert" aria-label="Approval audit conflict">
      <strong>Check approval audit</strong>
      <p>
        The audit trail could not verify the review, approval or reservation. Keep payment and 835 release
        paused. Do not repeat a payout.
      </p>
      <p>
        {signed
          ? 'Check the signed records for a reviewer approval and an independent Finance reservation. For a batch, match the Finance employee to the group reservation.'
          : role === 'finance'
            ? 'Compare the approval, reservation and any payout authorization. Ask Operations to verify the signed records for each specialist handoff and any batch reservation.'
            : 'Ask Finance to compare the approval and reservation. Operations can verify the signed records.'}
      </p>
    </aside>
  );
}

export function ClaimAudit(props: Source & { control?: { open: boolean; setOpen: (show: boolean) => void } }) {
  const [visible, show] = useState(false);
  const {open, setOpen} = props.control ?? {open: visible, setOpen: show};
  return (
    <>
      <button
        className="claim-button audit-trigger"
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Audit trail
      </button>
      <Drawer
        anchor="right"
        open={open}
        onClose={() => setOpen(false)}
        PaperProps={{
          role: 'dialog',
          'aria-label': 'Claim audit trail',
          sx: { width: 'min(100%, 560px)' },
        }}
      >
        <section className="claim-trail">
          <div className="trail-heading">
            <h2>Claim audit trail</h2>
            <button type="button" className="claim-button" onClick={() => setOpen(false)}>
              Close audit trail
            </button>
          </div>
          {open && 'local' in props && props.paymentIntegrations && !props.batch.s3Demo &&
            (props.role === 'finance' || props.role === 'admin') &&
            <PaymentSetupAudit batch={props.batch.id} claim={props.local.id} />}
          {open && <Timeline {...props} />}
        </section>
      </Drawer>
    </>
  );
}

export function ApprovalReview({ batch, claim, role, inspect, flag, disabled, error, refresh, assisted, route }: {
  route?: ((stage:'LEAD'|'AUDIT_ADMIN')=>void) | undefined;
  batch: string;
  assisted: boolean;
  claim: LocalRuns[number]['claims'][number];
  role: Operator;
  inspect: () => void;
  flag: () => void;
  error?: Error | null;
  disabled: boolean;
  refresh: () => Promise<boolean>;
}) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState('');
  const [confirming, confirm] = useState(false);
  const sent = claim.auditReferredAt;
  async function recheck() {
    setChecking(true);
    setResult('');
    confirm(false);
    try {
      const ok = await refresh();
      if (!ok) throw Error();
      const time = new Date().toLocaleTimeString();
      setResult(sent
        ? 'Checked at ' + time + ' · Still blocked pending Operations.'
        : 'Checked at ' + time + ' · No handoff recorded. Finance still owns this review.');
    } catch {
      setResult('Could not refresh the audit records. Check your connection and try again.');
    } finally {
      setChecking(false);
    }
  }
  const checkButton = <button className="claim-button" disabled={checking} onClick={recheck}>
    {checking ? 'Checking records…' : 'Recheck records'}
  </button>;
  return <section className="approval-review" tabIndex={-1} role="alert" aria-label="Approval audit conflict">
    <ApprovalRecovery route={route} disabled={disabled} batch={batch} assisted={assisted} claim={claim} role={role} inspect={inspect}>
    {sent ? <>
      {checkButton}
      <p role="status">{approvalRoute(claim) ? 'Routed' : 'Flagged for Operations'} · {new Date(approvalRoute(claim)?.at ?? sent).toLocaleString()}</p>

    </> : role !== 'finance' ? <p>Finance owns this review and can flag missing records for Operations.</p>
      : error ? <>
        {checkButton}
        <strong>Handoff requires review</strong>
        <CommandAlert error={error} grouped={false} />
      </> : confirming ? <>
        <p>Send this claim to the Operations work queue? The hold will remain in place.</p>
        <button className="claim-button primary" disabled={disabled} onClick={flag}>{disabled ? 'Checking handoff…' : 'Confirm handoff'}</button>
        <button disabled={disabled} className="claim-button" onClick={() => confirm(false)}>Cancel</button>
      </> : <>
        {!handoffOnly(claim) && <p>Missing or inconsistent evidence? Ask Operations to verify the signed records.</p>}
        <button className="claim-button primary" disabled={disabled} onClick={() => confirm(true)}>Flag for Operations</button>
      </>}
    </ApprovalRecovery>
    <div role="status" aria-live="polite">{checking ? 'Refreshing the approval audit…' : result}</div>
  </section>;
}
