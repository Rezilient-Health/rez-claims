import { BalanceFields, BalanceComparison, parseBalances, type BalanceDraft } from './BalanceEvidence.js';
import { accumulatorIssue, compareAccumulator } from '@rez-claims/contracts';
import { useState } from 'react';
import {
  SupportReply,
  planSummary,
  supportNotes,
  supportTypes,
  type LocalCommand,
  type LocalRuns,
  type SupportRecord,
} from '@rez-claims/contracts';

type Claim = LocalRuns[number]['claims'][number];
type Props = {
  claim: Claim;
  record: SupportRecord;
  disabled: boolean;
  canReview: boolean;
  submit: (command: LocalCommand) => void;
};

const outcomes = {
  SUPPORTS: 'Supports the provision',
  CONFLICTS: 'Conflicts with the provision',
  INCOMPLETE: 'Incomplete evidence',
};

export function SupportReview({ claim, record, disabled, canReview, submit }: Props) {
  const [balances, setBalances] = useState<BalanceDraft>({});
  const [checking, check] = useState(false);
  const [editing, edit] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [draft, set] = useState({
    source: '',
    serviceDate: '',
    received: '',
    kind: '',
    plan: '',
    section: '',
    version: '',
    outcome: '',
  });
  const change = (key: keyof typeof draft, value: string) => {
    set({ ...draft, [key]: value.toUpperCase() });
    confirm(false);
  };
  const { step, reference, serviceDate, request, planEvent, reply, response } = record;
  const priceMismatch = reply?.balances && reply.balances.allowed !== claim.review?.total;
  const disputed = step === 'DISPUTE' || step === 'SOURCE_DISPUTE';
  const comparing = step === 'RECEIVE';
  const done = step === 'CONFIRM';
  const today = new Date().toISOString().slice(0, 10);
  const cost = reference.kind === 'COST_SHARE';
  const includeBalances = cost && (draft.outcome === 'SUPPORTS' || draft.outcome === 'CONFLICTS');
  const entered = includeBalances ? parseBalances(balances) : undefined;
  const parsed = SupportReply.safeParse({...draft, ...(entered && {balances:entered})}).data;
  const issue = entered && accumulatorIssue(entered,serviceDate);
  const missing = includeBalances && !entered && (!!balances.design || draft.outcome === 'SUPPORTS');
  const invalid = entered && ('error' in compareAccumulator(entered,serviceDate) || (draft.outcome === 'SUPPORTS' && issue));
  const replyIssue = cost && reply && accumulatorIssue(reply.balances,serviceDate);
  const canConfirm = reply?.outcome === 'SUPPORTS' && !replyIssue;
  const mismatch = (['serviceDate', 'kind', 'plan', 'section', 'version'] as const).some(
    (key) => draft[key] && draft[key] !== (key === 'serviceDate' ? serviceDate : reference[key]),
  );
  const duplicate = claim.updates.some(
    (u) => u.support_record?.request === request && u.support_record.reply?.source === draft.source,
  );
  const earliestReceipt = reply?.received ?? serviceDate;
  const wrongDate = draft.received && (draft.received < earliestReceipt || draft.received > today);
  const invalidSource = draft.source && !SupportReply.shape.source.safeParse(draft.source).success;
  const ready = !!parsed && !duplicate && !mismatch && !wrongDate;
  const needsBalances = includeBalances && !comparing && !checking;
  const valid = comparing ? !!reply && !!response : ready && !needsBalances && !missing && !invalid;
  const blocked = disabled || !valid || !confirmed;
  const save = (action: 'RECEIVE' | 'CONFIRM' | 'DISPUTE') => {
    if (blocked || !canReview || done) return;
    const base = { planEvent, request, confirmed: true as const };
    const supportCheck =
      action === 'RECEIVE'
        ? parsed && { ...base, step: action, reply: parsed }
        : response && { ...base, step: action, response };
    if (!supportCheck) return;
    submit({
      action: 'review_update',
      id: claim.id,
      version: claim.version,
      owner: 'REVIEWER',
      operation: 'NOTE',
      supportCheck,
      note: supportNotes[action],
    });
  };
  return (
    <section className="zero-decision plan-check" aria-label="Supporting evidence">
      <div className="zero-heading">
        <small>Claims Review · Payment on hold</small>
        <h3>
          {done
            ? priceMismatch ? 'Pricing review needed' : 'Policy disposition pending'
            : comparing
              ? 'Compare response'
              : editing
                ? checking ? 'Compare deductible balances' : 'Record written response'
                : disputed
                  ? 'Clarification requested'
                  : 'Waiting for evidence'}
        </h3>
      </div>
      <div className="zero-finding">
        <strong>Verified provision</strong>
        <span>{planSummary(reference)}</span>
        <span>Service date · {serviceDate}</span>
      </div>
      {step === 'REQUEST' && (
        <p>
          {claim.updates.find(u => u.revision === record.requestRevision)?.note.replace('Manual review pending. I reviewed the findings. ', '')}
        </p>
      )}
      {step === 'SOURCE_DISPUTE' && <p>{supportNotes.SOURCE_DISPUTE}</p>}
      {reply && !editing && (
        <div className="zero-finding">
          <strong>
            {supportTypes[reply.kind]} · {reply.source}
          </strong>
          <span>
            Received {reply.received} · Service {reply.serviceDate}
          </span>
          <span>
            {reply.plan} · Section {reply.section} · Version {reply.version}
          </span>
          <strong>{disputed ? 'Disputed response' : outcomes[reply.outcome]}</strong>
        </div>
      )}
      {!editing && reply?.balances && <BalanceComparison value={reply.balances} service={serviceDate} priced={claim.review?.total}/>}
      {!editing && replyIssue && !reply?.balances && <p>{replyIssue}</p>}
      {done && priceMismatch && canReview ? <>
        <p>The written allowance differs from the recorded price. Send the evidence to Pricing before a policy decision.</p>
        <label className="zero-confirm">
          <input type="checkbox" checked={confirmed} disabled={disabled} onChange={e=>confirm(e.target.checked)}/>
          I compared the allowance and recorded price.
        </label>
        <button className="run-button" disabled={disabled || !confirmed} onClick={()=>submit({
          action:'review_update',id:claim.id,version:claim.version,operation:'ESCALATE',owner:'PRICING',
          supportCheck:{step:'PRICE_REVIEW',planEvent,request,response:response!,confirmed:true},
          note:supportNotes.PRICE_REVIEW,
        })}>Send to Pricing</button>
      </> : done ? (
        <p>
          Evidence confirmed. An authorized policy decision is still required before the hold can be
          released.
        </p>
      ) : !canReview ? (
        <p>Claims Review owns the next check.</p>
      ) : !editing && !comparing ? (
        <>
          <p>
            {disputed
              ? 'Obtain a corrected written response with a new reference.'
              : 'Record the written response when it arrives.'}
          </p>
          <button className="run-button" disabled={disabled} onClick={() => edit(true)}>
            Record response
          </button>
        </>
      ) : (
        <>
          {!comparing && !checking && (
            <>
              <label>
                Response reference
                <input
                  value={draft.source}
                  placeholder="SYN-"
                  disabled={disabled}
                  maxLength={24}
                  onChange={(e) => change('source', e.target.value)}
                />
              </label>
              {invalidSource && <small role="alert">Use SYN- followed by letters or digits.</small>}
              {duplicate && (
                <small role="alert">This reference has already been used. Check the new response.</small>
              )}
              <label>
                Service date
                <input
                  type="date"
                  disabled={disabled}
                  value={draft.serviceDate}
                  onChange={(e) => change('serviceDate', e.target.value)}
                />
              </label>
              <label>
                Received date
                <input
                  type="date"
                  min={earliestReceipt}
                  max={today}
                  disabled={disabled}
                  value={draft.received}
                  onChange={(e) => change('received', e.target.value)}
                />
              </label>
              {wrongDate && (
                <small role="alert">Use a receipt date from {earliestReceipt} through today.</small>
              )}
              <label>
                Evidence type
                <select
                  disabled={disabled}
                  value={draft.kind}
                  onChange={(e) => change('kind', e.target.value)}
                >
                  <option value="">Select type</option>
                  {Object.entries(supportTypes).map(([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {(['plan', 'section', 'version'] as const).map((key) => (
                <label key={key}>
                  {{ plan: 'Plan ID', section: 'Document section', version: 'Source version' }[key]}
                  <input
                    disabled={disabled}
                    maxLength={20}
                    value={draft[key]}
                    onChange={(e) => change(key, e.target.value)}
                  />
                </label>
              ))}
              {mismatch && (
                <small role="alert">
                  The date, evidence type and plan details must match the verified provision. Request
                  clarification if the source differs.
                </small>
              )}
              <label>
                Response outcome
                <select
                  disabled={disabled}
                  value={draft.outcome}
                  onChange={(e) => change('outcome', e.target.value)}
                >
                  <option value="">Select outcome</option>
                  {Object.entries(outcomes).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {needsBalances && <button className="run-button" disabled={disabled || !ready}
            onClick={()=>{confirm(false);check(true);}}>Check deductible balances</button>}
          {checking && <>
            <div className="zero-finding">
              <strong>{draft.source} · {draft.received}</strong>
              <span>{outcomes[draft.outcome as keyof typeof outcomes]}</span>
              <button className="claim-button" disabled={disabled} onClick={()=>{confirm(false);check(false);}}>Edit response</button>
            </div>
            <BalanceFields value={balances} disabled={disabled} change={next=>{setBalances(next);confirm(false);}}/>
            {missing && <small>Complete the dates and amounts with up to two decimal places, or record incomplete evidence.</small>}
            {entered && <BalanceComparison value={entered} service={serviceDate} priced={claim.review?.total}/>}
            {invalid && draft.outcome === 'SUPPORTS' && <small>Correct the entry or record a conflict for clarification.</small>}
          </>}
          {comparing && !canConfirm && (
            <p>Dispute this response and obtain clarification before continuing.</p>
          )}
          {!needsBalances && <label className="zero-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={disabled || !valid}
              onChange={(e) => confirm(e.target.checked)}
            />
            {comparing
              ? 'I compared the written response with the verified provision.'
              : 'I checked these details against the written response.'}
          </label>}
          {comparing ? (
            <>
              {canConfirm && (
                <button className="run-button" disabled={blocked} onClick={() => save('CONFIRM')}>
                  Confirm evidence
                </button>
              )}
              <button
                className={canConfirm ? 'claim-button' : 'run-button'}
                disabled={blocked}
                onClick={() => save('DISPUTE')}
              >
                Dispute response
              </button>
            </>
          ) : (
            <>
              {!needsBalances && <button className="run-button" disabled={blocked} onClick={() => save('RECEIVE')}>
                Save response
              </button>}
              <button
                className="claim-button"
                disabled={disabled}
                onClick={() => {
                  confirm(false);
                  check(false);
                  edit(false);
                }}
              >
                Back
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
