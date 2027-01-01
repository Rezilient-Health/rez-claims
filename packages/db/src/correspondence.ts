import { createHash, randomUUID } from 'node:crypto';
import { receiptTransition } from '@rez-claims/domain';
import { ReceiptReview, type ReviewReceipt, ContactReceipt, ContactView, type ContactCommand, type EmployeeAudit, type ProcessingPolicy, type TestMailbox } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type Source = { external?:"SETTLEMENT"|"DELIVERY"; roster?:boolean; terms?:boolean; requestId:string; revision:number; correction:boolean; line:string; responses:number };
type Last = Pick<ContactView, 'option'|'sequence'|'state'|'reference'|'delivery'|'reply'|'secureFollowup'> & {
  requestId:string; issue:string; at:Date; recipient:string|null;
};
export const contactOwner=(v:SourceWithoutResponses)=>v.external==='SETTLEMENT'?'finance':v.external==='DELIVERY'?'admin':v.roster?'benefits':v.terms?'pricing':'reviewer';
type SourceWithoutResponses=Omit<Source,'responses'>;
const issueFor = (correction:boolean) => correction ? 'CORRECTED_837' : 'CODING';
const template = 'source-v1';

export async function contactViews(tx:Tx,p:ProcessingPolicy, sources:Source[], config:TestMailbox|undefined, routeSequence:number) {
  const ids = sources.map(r=>r.requestId);
  const rows = !ids.length ? [] : await tx.$queryRaw<Last[]>`
    SELECT DISTINCT ON (c.request_id,c.issue) c.request_id AS "requestId", c.issue,
      c.sequence,c.edit AS option,c.state,COALESCE(c.reference,c.message_id::text) AS reference,
      c.recipient,a.at,latest.outcome AS delivery,
      (SELECT reference FROM local_contact_reviews WHERE receipt=latest.audit
        AND decision='SECURE_FOLLOWUP' ORDER BY sequence DESC LIMIT 1) AS "secureFollowup",
      CASE WHEN latest.outcome='REPLY' THEN latest.event_id END AS reply
    FROM local_correspondence c JOIN audit_events a ON a.id=c.audit
    LEFT JOIN LATERAL (
      SELECT audit,outcome,event_id FROM local_contact_receipts WHERE message_id=c.message_id ORDER BY seq DESC LIMIT 1
    ) latest ON true
    WHERE c.organization=${p.organization} AND c.employer_group=${p.group}
      AND c.request_id=ANY(${ids}::uuid[])
    ORDER BY c.request_id,c.issue,c.sequence DESC`;
  const day = new Date().toISOString().slice(0,10);
  const dated = config?.contacts.filter(c=>c.organization===p.organization && c.group===p.group &&
    c.from<=day && day<=c.through);
  const latest = new Map(rows.map(row=>[row.requestId+'/'+row.issue,row]));
  return sources.map(({responses,...source})=>{
    const issue=source.external ?? (source.roster?'PARTICIPATION':source.terms?'TERMS':issueFor(source.correction));
    const matches=dated?.filter(c=>source.external ? c.issue===source.external && c.partner===(source.external==='SETTLEMENT'?'BANK':'FINTHRIVE') : source.roster ? c.partner==='ROSTER_OWNER' && c.issue==='PARTICIPATION' : source.terms ? c.partner==='RATE_OWNER' && c.issue==='TERMS' :
      c.partner==='REVENUE_INTEGRITY' && c.issue==='CODING');
    const route=matches?.length===1 ? {...matches[0]!,mailbox:config!.mailbox} : null;
    const last=latest.get(source.requestId+'/'+issue);
    const context=createHash('sha256').update(JSON.stringify([p.organization,p.group,p.revision,source,responses,route,template])).digest('hex');
    const contact=ContactView.parse({
      context:last?.state==='SUBMITTED' ? context :
        createHash('sha256').update(JSON.stringify([context,routeSequence])).digest('hex'),
      sequence:last?.sequence ?? 0, option:last?.option ?? 'STANDARD',
      recipient:last?.state==='SUBMITTED' ? last.recipient : route?.recipient ?? null,
      secureFollowup:last?.secureFollowup??null, delivery:last?.delivery??null, reply:last?.reply??null,
      state:last?.state ?? 'NEW', reference:last?.reference ?? null, at:last?.at.toISOString() ?? null,
    });
    return {view:{...source,contact},route,issue,sourceContext:context};
  });
}

// A submitted row IS the isolated outbox. No network call or live delivery worker.
export async function recordContact(tx:Tx,p:ProcessingPolicy,employee:EmployeeAudit,
  current:Awaited<ReturnType<typeof contactViews>>[number],cmd:ContactCommand) {
  const {view,route,issue}=current;
  const {contact}=view;
  if (employee.role!==contactOwner(view) || cmd.requestId!==view.requestId || cmd.context!==contact.context ||
    cmd.sequence!==contact.sequence || !['NEW','DRAFT'].includes(contact.state)) throw Error('STALE_REVIEW');
  if (view.external && cmd.action!=='SAVE_CONTACT_DRAFT' && !cmd.windowChecked) throw Error('STALE_REVIEW');
  const send=cmd.action==='SUBMIT_TEST_REQUEST';
  if (send && !route) throw Error('NOT_ALLOWED');
  const reference=cmd.action==='RECORD_SECURE_REQUEST' ? cmd.reference : null;
  const state=send?'SUBMITTED':reference?'MANUAL':'DRAFT';
  const event=await tx.audit_events.create({data:{
    actor:employee.role,employee_id:employee.employeeId,employee_role:employee.role,
    entity:'correspondence',entity_id:cmd.requestId,action:cmd.action,
  }});
  await tx.$executeRaw`INSERT INTO local_correspondence
    (audit,organization,employer_group,request_id,issue,sequence,revision,context,template,edit,state,
     mailbox,recipient,approval,message_id,thread_id,reference)
    VALUES (${event.id}::uuid,${p.organization},${p.group},${cmd.requestId}::uuid,${issue},
     ${cmd.sequence+1},${p.revision},${send?current.sourceContext:cmd.context},${view.external ? 'prior-window-v1' : template},${cmd.option},${state},
     ${route?.mailbox??null},${route?.recipient??null},${route?.approval??null}::uuid,
     ${send?randomUUID():null}::uuid,${send?randomUUID():null}::uuid,${reference})`;
}

// Called under the active employer policy lock. A mismatch creates an isolated
// Integration record without attaching untrusted metadata to a claim.
export async function receiveContact(tx:Tx,p:ProcessingPolicy,mailbox:string,
  current:Awaited<ReturnType<typeof contactViews>>, input:unknown) {
  const parsed=ContactReceipt.safeParse(input);
  const event=parsed.success ? parsed.data : null;
  const digest=createHash('sha256').update(JSON.stringify(event ?? input) ?? 'invalid').digest('hex');
  const eventId=event?.eventId??null;
  const prior=await tx.$queryRaw<{digest:string}[]>`
    SELECT digest FROM local_contact_receipts WHERE organization=${p.organization}
      AND employer_group=${p.group} AND mailbox=${mailbox} AND (event_id=${eventId}::uuid OR digest=${digest})`;
  if (prior.some(r=>r.digest===digest)) return 'DUPLICATE';
  let outcome:string=event ? prior.length ? 'CONFLICT' : 'UNMATCHED' : 'MALFORMED';
  let message:string|null=null;
  if(event && !prior.length && event.organization===p.organization && event.group===p.group &&
    event.mailbox===mailbox && event.revision===p.revision) {
    const item=current.find(r=>r.view.requestId===event.requestId);
    if(item && item.route?.recipient===event.sender && item.view.contact.state==='SUBMITTED' &&
       item.view.contact.reference===event.messageId) {
      const [source]=await tx.$queryRaw<{at:Date; last:ContactReceipt['kind']|null}[]>`
        SELECT COALESCE(latest.occurred,a.at) AS at, latest.outcome AS last
        FROM local_correspondence c JOIN audit_events a ON a.id=c.audit
        LEFT JOIN LATERAL (
          SELECT occurred,outcome FROM local_contact_receipts WHERE message_id=c.message_id ORDER BY seq DESC LIMIT 1
        ) latest ON true
        WHERE c.organization=${p.organization} AND c.employer_group=${p.group} AND c.mailbox=${mailbox}
          AND c.recipient=${event.sender} AND c.request_id=${event.requestId}::uuid
          AND c.message_id=${event.messageId}::uuid AND c.thread_id=${event.threadId}::uuid
          AND c.revision=${p.revision} AND c.context=${item.view.contact.context}`;
      if(source) {
        if(Date.parse(event.occurred)<source.at.valueOf() || Date.parse(event.occurred)>Date.now() ||
          !receiptTransition(source.last,event.kind)) outcome='OUT_OF_ORDER';
        else { outcome=event.kind; message=event.messageId; }
      }
    }
  }
  const audit=await tx.audit_events.create({data:{
    actor:'test_inbox',entity:'contact_receipt',entity_id:message??randomUUID(),action:outcome,
  }});
  await tx.$executeRaw`INSERT INTO local_contact_receipts
    (organization,employer_group,mailbox,audit,event_id,digest,message_id,occurred,outcome)
    VALUES (${p.organization},${p.group},${mailbox},${audit.id}::uuid,${eventId}::uuid,${digest},
      ${message}::uuid,${message && event ? new Date(event.occurred):null},${outcome})`;
  return outcome;
}

// Never expose inbound identifiers from an unverified envelope. Older unknown
// outcomes stop needing review when the original message receives a later event.
export async function receiptQueue(tx:Tx,p:ProcessingPolicy) {
  const rows=await tx.$queryRaw<{receipt:string;at:Date;outcome:string;message:string|null;
    sequence:number;reference:string|null}[]>`
    SELECT r.audit AS receipt,a.at,r.outcome,r.message_id AS message,
      COALESCE(v.sequence,0) AS sequence,v.reference
    FROM local_contact_receipts r JOIN audit_events a ON a.id=r.audit
    LEFT JOIN LATERAL (
      SELECT sequence,decision,reference FROM local_contact_reviews
      WHERE receipt=r.audit ORDER BY sequence DESC LIMIT 1
    ) v ON true
    WHERE r.organization=${p.organization} AND r.employer_group=${p.group}
      AND (v.decision IS NULL OR v.decision='VERIFY_SOURCE')
      AND (r.message_id IS NULL OR (r.outcome IN ('UNKNOWN','BOUNCED') AND NOT EXISTS (
        SELECT 1 FROM local_contact_receipts later WHERE later.message_id=r.message_id AND later.seq>r.seq)))
    ORDER BY r.seq`;
  return rows.map(row=>ReceiptReview.parse({...row,at:row.at.toISOString(),revision:p.revision}));
}

export async function reviewReceipt(tx:Tx,p:ProcessingPolicy,employee:EmployeeAudit,cmd:ReviewReceipt) {
  if(employee.role!=='admin') throw Error('NOT_ALLOWED');
  const row=(await receiptQueue(tx,p)).find(r=>r.receipt===cmd.receipt);
  if(!row || row.revision!==cmd.revision || row.sequence!==cmd.sequence ||
     (cmd.decision==='VERIFY_SOURCE' ? row.sequence!==0 :
      cmd.decision!==(row.message?'SECURE_FOLLOWUP':'KEEP_ISOLATED'))) throw Error('STALE_REVIEW');
  const audit=await tx.audit_events.create({data:{
    actor:employee.role,employee_id:employee.employeeId,employee_role:employee.role,
    entity:'contact_review',entity_id:row.receipt,action:cmd.decision,
  }});
  await tx.$executeRaw`INSERT INTO local_contact_reviews(receipt,audit,sequence,revision,decision,reference)
    VALUES (${row.receipt}::uuid,${audit.id}::uuid,${row.sequence+1},${p.revision},${cmd.decision},${cmd.reference})`;
}
