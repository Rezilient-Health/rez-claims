import { createHash, randomUUID } from 'node:crypto';
import { MailboxSetup, type ConfigureMailbox, type EmployeeAudit, type ProcessingPolicy, type TestMailbox } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

// Only a server-provisioned test reference can be selected. Neither commands nor
// incoming messages can supply a contact, employer, mailbox or approval.
export async function mailboxSetup(tx:Tx, p:ProcessingPolicy, config?:TestMailbox) {
  const day=new Date().toISOString().slice(0,10);
  const mailbox=config?.mailbox??null;
  const routes=(config?.contacts??[]).filter(c=>c.organization===p.organization && c.group===p.group &&
    c.from<=day && day<=c.through).sort((a,b)=>a.approval.localeCompare(b.approval));
  const fingerprint=createHash('sha256').update(JSON.stringify([p.organization,p.group,p.revision,mailbox,routes])).digest('hex');
  const [last]=await tx.$queryRaw<{sequence:number;enabled:boolean;fingerprint:string}[]>`
    SELECT sequence,enabled,fingerprint FROM local_contact_routes WHERE organization=${p.organization}
      AND employer_group=${p.group} ORDER BY sequence DESC LIMIT 1`;
  const selected=last?.enabled??false;
  const unique=new Set(routes.map(r=>r.partner+'/'+r.issue)).size===routes.length &&
    new Set(routes.map(r=>r.approval)).size===routes.length;
  const status=!mailbox?'UNCONFIGURED':!routes.length?'NO_ROUTE':!unique?'AMBIGUOUS':
    !selected?'READY':last?.fingerprint===fingerprint?'ACTIVE':'CHANGED';
  return MailboxSetup.parse({fingerprint,sequence:last?.sequence??0,mailbox,routes,selected,status,enabled:status==='ACTIVE'});
}

export async function configureMailbox(tx:Tx,p:ProcessingPolicy,config:TestMailbox|undefined,
  employee:EmployeeAudit,cmd:ConfigureMailbox) {
  if(employee.role!=='admin') throw Error('NOT_ALLOWED');
  const current=await mailboxSetup(tx,p,config);
  if(current.fingerprint!==cmd.fingerprint || current.sequence!==cmd.sequence ||
     (cmd.enable ? current.status!=='READY' : !current.selected)) throw Error('STALE_REVIEW');
  const id=randomUUID();
  const event=await tx.audit_events.create({data:{
    actor:employee.role,employee_id:employee.employeeId,employee_role:employee.role,
    id,entity:'contact_route',entity_id:id,action:cmd.enable?'ENABLE_TEST_MAILBOX':'DISABLE_TEST_MAILBOX',
  }});
  await tx.$executeRaw`INSERT INTO local_contact_routes
    (organization,employer_group,sequence,audit,revision,fingerprint,mailbox,enabled,routes)
    VALUES (${p.organization},${p.group},${current.sequence+1},${event.id}::uuid,${p.revision},
      ${current.fingerprint},${current.mailbox},${cmd.enable},${JSON.stringify(current.routes)}::jsonb)`;
}
