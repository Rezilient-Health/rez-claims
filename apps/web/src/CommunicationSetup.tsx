import {useState} from 'react';
import type {ConfigureMailbox, MailboxSetup, ScheduleInbox} from '@rez-claims/contracts';

const guidance={
  UNCONFIGURED:'No test mailbox is configured. Request an approved mailbox reference from Integration.',
  NO_ROUTE:'No approved contact is current for this employer. Check the group and effective dates.',
  AMBIGUOUS:'Overlapping contacts or repeated approval IDs need correction before setup.',
  CHANGED:'The employer policy or contact list changed. Disable the previous selection before confirming this version.',
  READY:'Confirm the employer and approved contacts before enabling the test inbox and outbox.',
  ACTIVE:'The test inbox and outbox are enabled. Each request still requires confirmation.',
};
const partner={ROSTER_OWNER:'Roster owner',REVENUE_INTEGRITY:'Revenue Integrity',FINTHRIVE:'FinThrive',ELIGIBILITY:'Eligibility',RATE_OWNER:'Rate owner',BANK:'Bank'};
const issues={PARTICIPATION:'Provider participation',CODING:'Coding',SOURCE:'Source files',DELIVERY:'Delivery',COVERAGE:'Coverage',TERMS:'Terms',SETTLEMENT:'Settlement'};

export function CommunicationSetup({inbox,disabled,save,refresh}:{
  inbox:ScheduleInbox;disabled:boolean;save:(cmd:ConfigureMailbox)=>void;refresh:()=>void;
}) {
  const setup=inbox.mailboxSetup;
  return <section className="panel schedule-inbox" aria-label="Communications setup">
    <div className="communication-heading"><h2>Communications</h2>
      <button className="claim-button" disabled={disabled} onClick={refresh}>Check configuration</button></div>
    {setup && inbox.active ? <>
      <span>{inbox.active.organization} · {inbox.active.group} · Policy revision {inbox.active.revision}</span>
      <Route key={setup.fingerprint+'/'+setup.sequence} setup={setup} disabled={disabled} save={save}/>
    </> : <p>Activate an employer policy before configuring a test mailbox.</p>}
  </section>;
}
function Route({setup,disabled,save}:{setup:MailboxSetup;disabled:boolean;save:(cmd:ConfigureMailbox)=>void}) {
  const [checked,confirm]=useState(false);
  const {sequence,fingerprint,selected,status}=setup;
  return <div className="coding-request communication-route">
    <strong role="status">{setup.enabled?'Test route active':'Manual follow-up only'} · {setup.mailbox??'No mailbox'}</strong>
    <span>{guidance[status]}</span>
    {setup.routes.map((r,i)=><div key={r.approval+'/'+i}>
      <b>{partner[r.partner]} · {issues[r.issue]}</b>
      <div>{r.recipient} · {r.from} through {r.through}</div>
      <small>Approval · {r.approval}</small>
    </div>)}
    <small>External delivery is off. Open cases and recorded evidence stay available when disabled.</small>
    {(selected || status==='READY') && <>
      <label className="schedule-check">
        <input type="checkbox" checked={checked} onChange={e=>confirm(e.target.checked)}/>
        {selected?'I confirm the switch to manual follow-up.':'I verified the employer, mailbox and approved contacts.'}
      </label>
      <button className="claim-button primary" disabled={disabled || !checked}
        onClick={()=>save({action:'CONFIGURE_MAILBOX',sequence,fingerprint,enable:!selected,confirmed:true})}>
        {selected?'Disable test mailbox':'Enable test mailbox'}
      </button>
    </>}
  </div>;
}
