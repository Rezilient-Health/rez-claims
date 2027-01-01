import { useState } from 'react';
import { codingMessage, type ContactCommand, type ScheduleInbox } from '@rez-claims/contracts';

type Question = NonNullable<ScheduleInbox['sourceRequests']>[number];

export function SourceContact({ question, save, disabled }: {
  question: Question & {terms?:boolean;roster?:boolean};
  save: (command: ContactCommand) => void;
  disabled: boolean;
}) {
  const {requestId, correction, contact} = question;
  const {context, sequence, recipient, state} = contact;
  const [option, edit] = useState(contact.option);
  const [manual, mode] = useState(!recipient);
  const [reference, setReference] = useState('');
  const [checked, confirm] = useState(false);
  const base = {requestId, context, sequence, option};
  const confirmation = question.external ? {windowChecked:true as const} : {};
  const message = codingMessage(requestId, correction, option,question.terms,question.roster,question.external);
  const partner=question.external==='SETTLEMENT'?'Bank':question.external==='DELIVERY'?'FinThrive':null;
  const delivery = contact.secureFollowup
    ? 'Integration recorded secure follow-up · '+contact.secureFollowup+'. Verify the dated response.'
    : contact.delivery && {
    UNKNOWN: 'Delivery unknown · Integration is checking the original message.',
    BOUNCED: 'Delivery failed · Contact verification is in the Integration queue.',
    DELIVERED: 'Test delivery confirmed · Await a dated reply.',
    REPLY: partner?'Verify the response against the original transaction. The hold remains.':question.roster?'Verify the dated roster with Benefits before requesting a new revision.':'Reply received · Verify the source and share the dated evidence with Pricing.',
  }[contact.delivery];
  const recorded = state === 'MANUAL' || state === 'SUBMITTED';
  return (
    <div className="coding-request">
      <b>Case {requestId.slice(0,8)} · {partner?'Original payment':question.roster?'All service dates':'Line '+question.line} · Revision {question.revision}</b>
      {recorded ? <>
        <span role="status">{state === 'MANUAL' ? 'Secure request recorded' :
          delivery || 'Submitted to test outbox · Delivery unconfirmed'}</span>
        {contact.reply && <small>Reply reference · {contact.reply}</small>}
        <small>Request · {contact.reference} · {contact.at && new Date(contact.at).toLocaleString()}</small>
        <small>Payment stays on hold. Do not repeat the request.</small>
      </> : <>
        <span>{partner?'Check the agreed response window and prior requests before contacting '+partner+'.':question.roster?'Request dated participation from the roster owner.':question.terms?'Obtain dated, signed terms from the schedule owner.':correction ? 'Track the separate corrected 837.' : 'Confirm the submitted code and modifiers with Revenue Integrity.'}</span>
        {!recipient && <small>No unique approved test route. Ask Integration to check the contact or use an approved secure channel.</small>}
        <details className="evidence-draft">
          <summary>{partner?partner:question.roster?'Roster owner':question.terms?'Schedule owner':'Revenue Integrity'} request template</summary>
          <p>{message}</p>
          <label>Request wording
            <select value={option} disabled={disabled} onChange={e=>{
              edit(e.target.value as typeof option);
              confirm(false);
            }}>
              <option value="STANDARD">Standard request</option>
              <option value="INCLUDE_REFERENCE">Ask for the case reference</option>
              <option value="REQUEST_TIMELINE">Ask for a response date</option>
            </select>
          </label>
          {(state!=='DRAFT' || option!==contact.option) && <button className="claim-button" disabled={disabled}
            onClick={()=>save({...base,action:'SAVE_CONTACT_DRAFT'})}>Save draft</button>}
          {state==='DRAFT' && option===contact.option && <small role="status">Draft saved · No message sent</small>}
          {recipient && <label>Channel
            <select value={manual ? 'manual' : 'test'} disabled={disabled} onChange={e=>{
              mode(e.target.value==='manual');
              confirm(false);
            }}>
              <option value="test">Isolated test outbox</option>
              <option value="manual">Already sent securely</option>
            </select>
          </label>}
          {manual ? <label>Secure request reference
            <input value={reference} disabled={disabled} placeholder="SYN-…" maxLength={40}
              onChange={e=>{setReference(e.target.value); confirm(false);}} />
            <small>Use SYN- and 4–36 uppercase letters, numbers or hyphens. No patient details.</small>
          </label> : <small>Test recipient · {recipient} · No external delivery</small>}
          <label className="schedule-check">
            <input type="checkbox" checked={checked} disabled={disabled} onChange={e=>confirm(e.target.checked)} />
            {partner && 'I confirmed the response window passed and no other request is pending. '}{manual ? 'I verified the recipient and reference of the request already sent.' :
              'I verified the recipient and reviewed this test request.'}
          </label>
          <button className="claim-button" disabled={disabled || !checked || (manual && !/^SYN-[A-Z0-9-]{4,36}$/.test(reference))}
            onClick={()=>save(manual ? {...base,...confirmation,action:'RECORD_SECURE_REQUEST',reference,confirmed:true}
              : {...base,...confirmation,action:'SUBMIT_TEST_REQUEST',confirmed:true})}>
            {manual ? 'Record secure request' : 'Submit to test outbox'}
          </button>
        </details>
      </>}
    </div>
  );
}
