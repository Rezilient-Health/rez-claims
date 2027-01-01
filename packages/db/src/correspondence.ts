import { createHash, randomUUID } from 'node:crypto';
import { ContactView, type ContactCommand, type EmployeeAudit, type ProcessingPolicy, type TestMailbox } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type Source = { requestId:string; revision:number; correction:boolean; line:string; responses:number };
type Last = Pick<ContactView, 'option'|'sequence'|'state'|'reference'> & {
  requestId:string; issue:string; at:Date; recipient:string|null;
};
const issueFor = (correction:boolean) => correction ? 'CORRECTED_837' : 'CODING';
const template = 'source-v1';

export async function contactViews(tx:Tx,p:ProcessingPolicy, sources:Source[], config?:TestMailbox) {
  const ids = sources.map(r=>r.requestId);
  const rows = !ids.length ? [] : await tx.$queryRaw<Last[]>`
    SELECT DISTINCT ON (c.request_id,c.issue) c.request_id AS "requestId", c.issue,
      c.sequence,c.edit AS option,c.state,COALESCE(c.reference,c.message_id::text) AS reference,
      c.recipient,a.at
    FROM local_correspondence c JOIN audit_events a ON a.id=c.audit
    WHERE c.organization=${p.organization} AND c.employer_group=${p.group}
      AND c.request_id=ANY(${ids}::uuid[])
    ORDER BY c.request_id,c.issue,c.sequence DESC`;
  const day = new Date().toISOString().slice(0,10);
  const matches = config?.contacts.filter(c=>c.organization===p.organization && c.group===p.group &&
    c.partner==='REVENUE_INTEGRITY' && c.issue==='CODING' && c.from<=day && day<=c.through);
  const route = matches?.length===1 ? {...matches[0]!, mailbox:config!.mailbox} : null;
  const latest = new Map(rows.map(row=>[row.requestId+'/'+row.issue,row]));
  return sources.map(({responses,...source})=>{
    const issue=issueFor(source.correction);
    const last=latest.get(source.requestId+'/'+issue);
    const context=createHash('sha256').update(JSON.stringify([p.organization,p.group,p.revision,source,responses,route,template])).digest('hex');
    const contact=ContactView.parse({
      context, sequence:last?.sequence ?? 0, option:last?.option ?? 'STANDARD',
      recipient:last?.state==='SUBMITTED' ? last.recipient : route?.recipient ?? null,
      state:last?.state ?? 'NEW', reference:last?.reference ?? null, at:last?.at.toISOString() ?? null,
    });
    return {view:{...source,contact},route,issue};
  });
}

// A submitted row IS the isolated outbox. No network call or live delivery worker.
export async function recordContact(tx:Tx,p:ProcessingPolicy,employee:EmployeeAudit,
  current:Awaited<ReturnType<typeof contactViews>>[number],cmd:ContactCommand) {
  const {view,route,issue}=current;
  const {contact}=view;
  if (employee.role!=='reviewer' || cmd.requestId!==view.requestId || cmd.context!==contact.context ||
    cmd.sequence!==contact.sequence || !['NEW','DRAFT'].includes(contact.state)) throw Error('STALE_REVIEW');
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
     ${cmd.sequence+1},${p.revision},${cmd.context},${template},${cmd.option},${state},
     ${route?.mailbox??null},${route?.recipient??null},${route?.approval??null}::uuid,
     ${send?randomUUID():null}::uuid,${send?randomUUID():null}::uuid,${reference})`;
}
